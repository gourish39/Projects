import 'package:flutter_test/flutter_test.dart';
import 'package:tankwise/calc.dart';
import 'package:tankwise/models.dart';

FillUp f(double odo, double vol, {bool full = true, bool missed = false, int day = 0}) => FillUp(
      vehicleId: 'v',
      date: DateTime(2026, 1, 1).add(Duration(days: day)),
      odometer: odo,
      volume: vol,
      pricePerUnit: 2,
      totalCost: vol * 2,
      fullTank: full,
      missedPrevious: missed,
    );

void main() {
  final km = Vehicle(id: 'v', name: 'Car');
  final mi = Vehicle(id: 'v', name: 'Car', distanceUnit: DistanceUnit.mi, volumeUnit: VolumeUnit.gallonUs);

  test('full-tank algorithm with a partial fill carried over', () {
    final segs = economySegments([
      f(1000, 40),
      f(1300, 15, full: false),
      f(1500, 20),
    ]);
    expect(segs, hasLength(1));
    expect(segs.single.distance, 500);
    expect(segs.single.volume, 35);
    expect(economyValue(km, 500, 35), closeTo(7.0, 1e-9));
  });

  test('missed fill-up breaks the chain', () {
    final segs = economySegments([
      f(1000, 40),
      f(1500, 30),
      f(2500, 30, missed: true), // unknown fuel in between: no segment
      f(3000, 32),
    ]);
    expect(segs.map((s) => s.distance), [500, 500]);
  });

  test('order-independent and MPG for miles', () {
    final segs = economySegments([f(1300, 10), f(1000, 12)]);
    expect(segs.single.distance, 300);
    expect(economyValue(mi, 300, 10), 30);
    expect(economyUnit(mi), 'MPG');
    expect(economyUnit(km), 'L/100km');
  });

  test('stats totals, cost per km and monthly buckets', () {
    final fills = [f(1000, 40, day: 0), f(1500, 35, day: 10), f(2000, 30, day: 40)];
    final costs = [CostEntry(vehicleId: 'v', date: DateTime(2026, 2, 5), category: 'Service', amount: 100)];
    final st = computeStats(km, fills, costs);
    expect(st.fuelCost, 210);
    expect(st.otherCost, 100);
    expect(st.trackedDistance, 1000);
    expect(st.costPerDistance, closeTo(0.31, 1e-9));
    expect(st.avgEconomy, closeTo(6.5, 1e-9)); // 65 L over 1000 km
    expect(st.monthly.keys, ['2026-01', '2026-02']);
    expect(st.monthly['2026-02']!.other, 100);
    expect(st.distancePerDay, closeTo(25, 1e-9));
  });

  test('reminder status by date and odometer', () {
    final now = DateTime(2026, 3, 1);
    expect(reminderStatus(Reminder(vehicleId: 'v', title: 'x', dueDate: DateTime(2026, 2, 20)), now: now).state,
        ReminderState.overdue);
    expect(reminderStatus(Reminder(vehicleId: 'v', title: 'x', dueDate: DateTime(2026, 3, 10)), now: now).state,
        ReminderState.dueSoon);
    final byOdo = reminderStatus(Reminder(vehicleId: 'v', title: 'x', dueOdometer: 12000),
        now: now, currentOdometer: 10000, distancePerDay: 50);
    expect(byOdo.state, ReminderState.upcoming);
    expect(byOdo.estimatedDate, DateTime(2026, 4, 10));
  });

  test('recurring reminder schedules the next one', () {
    final r = Reminder(vehicleId: 'v', title: 'Oil', dueOdometer: 10000, repeatDistance: 10000);
    final next = nextOccurrence(r, completedOn: DateTime(2026, 1, 1), odometer: 10200)!;
    expect(next.dueOdometer, 20200);
    expect(next.dueDate, isNull);
  });

  test('local insight flags a bad tank', () {
    final fills = [
      f(0, 30), f(500, 30), f(1000, 30), f(1500, 30), f(2000, 30), f(2500, 45),
    ];
    final st = computeStats(km, fills, []);
    final ins = localInsights(st, fills);
    expect(ins.any((i) => i.title == 'Fuel economy dropped'), isTrue);
  });
}
