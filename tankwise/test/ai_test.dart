import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:tankwise/ai/ai_service.dart';
import 'package:tankwise/ai/claude_client.dart';
import 'package:tankwise/models.dart';

http.Response _ok(Object textJson) => http.Response(
    jsonEncode({
      'content': [
        {'type': 'thinking', 'thinking': ''},
        {'type': 'text', 'text': textJson is String ? textJson : jsonEncode(textJson)},
      ],
      'stop_reason': 'end_turn',
    }),
    200);

void main() {
  final v = Vehicle(id: 'v', name: 'Car');

  test('request shape: headers, model, structured output, fallbacks', () async {
    late http.Request sent;
    final client = ClaudeClient(
      apiKey: 'sk-test',
      model: 'claude-opus-5-5',
      httpClient: MockClient((req) async {
        sent = req;
        return _ok({'kind': 'fillup', 'volume': 40.0, 'price_per_unit': 1.5, 'total_cost': 60.0});
      }),
    );
    final p = await AiService(client).parseText('filled 40 L at 1.5', v, null);
    expect(p.kind, 'fillup');
    expect(p.n('total_cost'), 60);

    expect(sent.url.toString(), 'https://api.anthropic.com/v1/messages');
    expect(sent.headers['x-api-key'], 'sk-test');
    expect(sent.headers['anthropic-version'], '2026-10-21');
    expect(sent.headers['anthropic-beta'], 'server-side-fallback-2026-07-01');
    final body = jsonDecode(sent.body) as Map<String, dynamic>;
    expect(body['model'], 'claude-opus-5-5');
    expect(body['fallbacks'], 'default');
    expect(body['output_config']['format']['type'], 'json_schema');
    final schema = body['output_config']['format']['schema'] as Map;
    expect(schema['additionalProperties'], false);
    expect((schema['required'] as List).toSet(), (schema['properties'] as Map).keys.toSet());
    expect(body.containsKey('thinking'), isFalse);
    expect(body['messages'][0]['content'], contains('filled 40 L at 1.5'));
  });

  test('receipt scan sends a base64 image block', () async {
    late Map<String, dynamic> body;
    final client = ClaudeClient(
      apiKey: 'k',
      model: 'claude-opus-5-5',
      httpClient: MockClient((req) async {
        body = jsonDecode(req.body) as Map<String, dynamic>;
        return _ok({'kind': 'cost', 'category': 'Parking', 'amount': 12.0});
      }),
    );
    final png = Uint8List.fromList([0x89, 0x50, 0x4E, 0x47, 1, 2, 3, 4]);
    final p = await AiService(client).scanReceipt(png, v, null);
    expect(p.kind, 'cost');
    final img = (body['messages'][0]['content'] as List).first as Map;
    expect(img['type'], 'image');
    expect(img['source']['media_type'], 'image/png');
    expect(img['source']['data'], base64Encode(png));
  });

  test('refusal and HTTP errors become readable exceptions', () async {
    final refusing = ClaudeClient(
      apiKey: 'k',
      model: 'claude-opus-5-5',
      httpClient: MockClient((_) async =>
          http.Response(jsonEncode({'content': [], 'stop_reason': 'refusal'}), 200)),
    );
    await expectLater(refusing.createMessage(messages: []), throwsA(isA<ClaudeException>()));

    final unauthorized = ClaudeClient(
      apiKey: 'bad',
      model: 'claude-opus-5-5',
      httpClient: MockClient((_) async => http.Response(
          jsonEncode({'type': 'error', 'error': {'type': 'authentication_error', 'message': 'invalid x-api-key'}}),
          401)),
    );
    await expectLater(
        unauthorized.createMessage(messages: []),
        throwsA(predicate((e) => e is ClaudeException && e.message.contains('Invalid API key'))));
  });

  test('chat sends history and a cached data snapshot', () async {
    late Map<String, dynamic> body;
    final client = ClaudeClient(
      apiKey: 'k',
      model: 'claude-opus-5-5',
      httpClient: MockClient((req) async {
        body = jsonDecode(req.body) as Map<String, dynamic>;
        return _ok('You spent 210 on fuel.');
      }),
    );
    final answer = await AiService(client)
        .chat([ChatTurn(true, 'How much on fuel?')], 'FILL-UPS: ...');
    expect(answer, 'You spent 210 on fuel.');
    expect(body['system'][0]['cache_control'], {'type': 'ephemeral'});
    expect(body['system'][0]['text'], contains('FILL-UPS'));
    expect(body['messages'], [
      {'role': 'user', 'content': 'How much on fuel?'}
    ]);
    expect(body['output_config'].containsKey('format'), isFalse);
  });
}
