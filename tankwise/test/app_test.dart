import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:tankwise/main.dart';
import 'package:tankwise/store.dart';

void main() {
  testWidgets('welcome -> sample data -> all tabs render', (tester) async {
    SharedPreferences.setMockInitialValues({});
    final state = AppState();
    await tester.runAsync(state.load);
    await tester.pumpWidget(ChangeNotifierProvider.value(value: state, child: const TankwiseApp()));
    await tester.pumpAndSettle();

    expect(find.text('Try with sample data'), findsOneWidget);
    await tester.tap(find.text('Try with sample data'));
    await tester.pumpAndSettle();

    expect(find.text('Overview'), findsOneWidget);
    expect(find.text('Reminders'), findsOneWidget);

    await tester.tap(find.text('History'));
    await tester.pumpAndSettle();
    expect(find.text('Fuel'), findsOneWidget);

    await tester.tap(find.text('Stats'));
    await tester.pumpAndSettle();
    expect(find.text('AI analysis'), findsOneWidget);

    await tester.tap(find.text('Assistant').last);
    await tester.pumpAndSettle();
    expect(find.text('Ask about your car'), findsOneWidget);

    // Data persisted
    final prefs = await SharedPreferences.getInstance();
    expect(prefs.getString('tankwise.data.v1'), contains('Corolla'));
  });

  testWidgets('AI action without API key asks to connect Claude', (tester) async {
    SharedPreferences.setMockInitialValues({});
    final state = AppState();
    await tester.runAsync(state.load);
    state.loadSampleData();
    await tester.pumpWidget(ChangeNotifierProvider.value(value: state, child: const TankwiseApp()));
    await tester.pumpAndSettle();
    await tester.tap(find.byIcon(Icons.add));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Just type it'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField), 'filled 40 L');
    await tester.tap(find.text('Create entry'));
    await tester.pumpAndSettle();
    expect(find.text('Connect Claude'), findsOneWidget);
  });
}
