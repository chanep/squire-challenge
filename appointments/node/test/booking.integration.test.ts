import 'dotenv/config';
import assert from 'node:assert/strict';
import { ChildProcess, spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { after, before, describe, it } from 'node:test';
import { PrismaPg } from '@prisma/adapter-pg';
import { toLocalTime } from '../src/common/time';
import { PrismaClient } from '../src/generated/prisma/client';

interface ShopCatalog {
  id: string;
  name: string;
  timezone: string;
  staff: { id: string; name: string }[];
  services: { id: string; name: string; durationMin: number; priceCents: number }[];
}

interface AppointmentDto {
  id: string;
  shopId: string;
  staffId: string;
  serviceId: string;
  customerName: string;
  customerPhone: string;
  start: string;
  end: string;
  status: 'booked' | 'cancelled';
}

interface SeriesDto {
  id: string;
  occurrences: AppointmentDto[];
}

interface DayAvailabilityDto {
  date: string;
  slots: { start: string; staffIds: string[] }[];
}

interface ScheduleDayDto {
  date: string;
  timezone: string;
  staff: {
    id: string;
    name: string;
    appointments: (AppointmentDto & { serviceName: string })[];
  }[];
}

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        reject(new Error('Failed to bind ephemeral port'));
        return;
      }
      const { port } = address;
      server.close(() => resolve(port));
    });
    server.on('error', reject);
  });
}

async function waitForServer(baseUrl: string, proc: ChildProcess, timeoutMs = 15_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (proc.exitCode !== null) {
      throw new Error(`API process exited early with code ${proc.exitCode}`);
    }
    try {
      const res = await fetch(`${baseUrl}/shops`);
      if (res.ok) return;
    } catch {
      // Server not listening yet
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`API server did not become ready within ${timeoutMs}ms`);
}

describe('Booking & Recurring Series Integration Tests', () => {
  let serverProc: ChildProcess;
  let prisma: PrismaClient;
  let baseUrl: string;

  let corner: ShopCatalog;
  let luxe: ShopCatalog;
  let jordan: { id: string; name: string };
  let haircut: { id: string; name: string; durationMin: number };
  let beardTrim: { id: string; name: string; durationMin: number };

  const createdAppointmentIds = new Set<string>();
  const createdSeriesIds = new Set<string>();

  async function request<T>(method: string, path: string, body?: unknown): Promise<{ status: number; body: T }> {
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const parsed = (await res.json()) as T;
    return { status: res.status, body: parsed };
  }

  function trackAppointment(id: string) {
    createdAppointmentIds.add(id);
  }

  function trackSeries(series: SeriesDto) {
    createdSeriesIds.add(series.id);
    for (const occ of series.occurrences) {
      createdAppointmentIds.add(occ.id);
    }
  }

  before(async () => {
    const port = await getFreePort();
    baseUrl = `http://127.0.0.1:${port}`;
    serverProc = spawn(process.execPath, ['dist/main.js'], {
      env: { ...process.env, PORT: String(port) },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    await waitForServer(baseUrl, serverProc);

    prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });

    const { status, body: shops } = await request<ShopCatalog[]>('GET', '/shops');
    assert.equal(status, 200);

    const foundCorner = shops.find((s) => s.name === 'Corner Barbers');
    const foundLuxe = shops.find((s) => s.name === 'Luxe Salon');
    assert.ok(foundCorner, 'Corner Barbers seed shop must exist');
    assert.ok(foundLuxe, 'Luxe Salon seed shop must exist');
    corner = foundCorner;
    luxe = foundLuxe;

    const foundJordan = corner.staff.find((s) => s.name === 'Jordan');
    const foundHaircut = corner.services.find((s) => s.name === 'Haircut');
    const foundBeard = corner.services.find((s) => s.name === 'Beard Trim');
    assert.ok(foundJordan, 'Jordan seed staff must exist');
    assert.ok(foundHaircut, 'Haircut seed service must exist');
    assert.ok(foundBeard, 'Beard Trim seed service must exist');
    jordan = foundJordan;
    haircut = foundHaircut;
    beardTrim = foundBeard;
  });

  after(async () => {
    try {
      if (prisma) {
        if (createdAppointmentIds.size > 0) {
          await prisma.appointment.deleteMany({ where: { id: { in: [...createdAppointmentIds] } } });
        }
        if (createdSeriesIds.size > 0) {
          await prisma.appointmentSeries.deleteMany({ where: { id: { in: [...createdSeriesIds] } } });
        }
        await prisma.$disconnect();
      }
    } finally {
      if (serverProc && serverProc.exitCode === null) {
        serverProc.kill('SIGTERM');
      }
    }
  });

  it('books a recurring series, blocks availability, and appears in schedule day view', async () => {
    // 2027-02-02 10:00 America/New_York (EST, UTC-5) = 15:00Z
    const res = await request<SeriesDto>('POST', '/appointment-series', {
      shopId: corner.id,
      serviceId: haircut.id,
      staffId: jordan.id,
      start: '2027-02-02T15:00:00.000Z',
      everyWeeks: 2,
      count: 3,
      customerName: 'Test Series User',
      customerPhone: '+15550001111',
    });

    assert.equal(res.status, 201);
    assert.ok(res.body.id);
    assert.equal(res.body.occurrences.length, 3);
    trackSeries(res.body);

    assert.deepEqual(
      res.body.occurrences.map((o) => o.start),
      ['2027-02-02T15:00:00.000Z', '2027-02-16T15:00:00.000Z', '2027-03-02T15:00:00.000Z'],
    );
    for (const occ of res.body.occurrences) {
      assert.equal(occ.status, 'booked');
      assert.equal(new Date(occ.end).getTime() - new Date(occ.start).getTime(), haircut.durationMin * 60_000);
    }

    // Appears in day view for occurrence #2
    const scheduleRes = await request<ScheduleDayDto>('GET', `/shops/${corner.id}/schedule?date=2027-02-16`);
    assert.equal(scheduleRes.status, 200);
    const jordanSchedule = scheduleRes.body.staff.find((s) => s.id === jordan.id);
    assert.ok(jordanSchedule?.appointments.some((a) => a.id === res.body.occurrences[1].id));

    // Blocks availability for occurrence #2
    const availRes = await request<DayAvailabilityDto[]>(
      'GET',
      `/shops/${corner.id}/availability?serviceId=${haircut.id}&staffId=${jordan.id}&date=2027-02-16&days=1`,
    );
    assert.equal(availRes.status, 200);
    assert.equal(
      availRes.body[0].slots.some((s) => s.start === '2027-02-16T15:00:00.000Z'),
      false,
    );
  });

  it('preserves shop-local wall-clock time across spring-forward and fall-back DST transitions', async () => {
    // Spring-forward: America/New_York switches to EDT on 2027-03-14
    const springRes = await request<SeriesDto>('POST', '/appointment-series', {
      shopId: corner.id,
      serviceId: haircut.id,
      staffId: jordan.id,
      start: '2027-03-07T15:00:00.000Z', // 10:00 EST
      everyWeeks: 1,
      count: 3,
      customerName: 'DST Spring User',
      customerPhone: '+15550002222',
    });
    assert.equal(springRes.status, 201);
    trackSeries(springRes.body);
    assert.deepEqual(
      springRes.body.occurrences.map((o) => o.start),
      [
        '2027-03-07T15:00:00.000Z', // 10:00 EST (UTC-5)
        '2027-03-14T14:00:00.000Z', // 10:00 EDT (UTC-4)
        '2027-03-21T14:00:00.000Z', // 10:00 EDT (UTC-4)
      ],
    );
    for (const occ of springRes.body.occurrences) {
      assert.equal(toLocalTime(new Date(occ.start), corner.timezone), '10:00');
    }

    // Fall-back: America/New_York switches to EST on 2027-11-07
    const fallRes = await request<SeriesDto>('POST', '/appointment-series', {
      shopId: corner.id,
      serviceId: haircut.id,
      staffId: jordan.id,
      start: '2027-10-31T14:00:00.000Z', // 10:00 EDT
      everyWeeks: 1,
      count: 3,
      customerName: 'DST Fall User',
      customerPhone: '+15550003333',
    });
    assert.equal(fallRes.status, 201);
    trackSeries(fallRes.body);
    assert.deepEqual(
      fallRes.body.occurrences.map((o) => o.start),
      [
        '2027-10-31T14:00:00.000Z', // 10:00 EDT (UTC-4)
        '2027-11-07T15:00:00.000Z', // 10:00 EST (UTC-5)
        '2027-11-14T15:00:00.000Z', // 10:00 EST (UTC-5)
      ],
    );
    for (const occ of fallRes.body.occurrences) {
      assert.equal(toLocalTime(new Date(occ.start), corner.timezone), '10:00');
    }
  });

  it('books all-or-nothing and returns 409 with all conflicting occurrence starts', async () => {
    // Block weeks 2 and 4 at 11:00 EDT (15:00Z)
    const blocker1 = await request<AppointmentDto>('POST', '/appointments', {
      shopId: corner.id,
      serviceId: haircut.id,
      staffId: jordan.id,
      start: '2027-04-13T15:00:00.000Z',
      customerName: 'Blocker 1',
      customerPhone: '+15550004441',
    });
    assert.equal(blocker1.status, 201);
    trackAppointment(blocker1.body.id);

    const blocker2 = await request<AppointmentDto>('POST', '/appointments', {
      shopId: corner.id,
      serviceId: haircut.id,
      staffId: jordan.id,
      start: '2027-04-27T15:00:00.000Z',
      customerName: 'Blocker 2',
      customerPhone: '+15550004442',
    });
    assert.equal(blocker2.status, 201);
    trackAppointment(blocker2.body.id);

    const conflictRes = await request<{ conflicts: string[] }>('POST', '/appointment-series', {
      shopId: corner.id,
      serviceId: haircut.id,
      staffId: jordan.id,
      start: '2027-04-06T15:00:00.000Z',
      everyWeeks: 1,
      count: 4,
      customerName: 'Should Fail Series',
      customerPhone: '+15550004443',
    });

    assert.equal(conflictRes.status, 409);
    assert.deepEqual(conflictRes.body.conflicts, ['2027-04-13T15:00:00.000Z', '2027-04-27T15:00:00.000Z']);

    // Verify occurrence #1 was NOT booked (remains available)
    const availRes = await request<DayAvailabilityDto[]>(
      'GET',
      `/shops/${corner.id}/availability?serviceId=${haircut.id}&staffId=${jordan.id}&date=2027-04-06&days=1`,
    );
    assert.equal(
      availRes.body[0].slots.some((s) => s.start === '2027-04-06T15:00:00.000Z'),
      true,
    );
  });

  it('cancels a single occurrence alone without affecting sibling occurrences', async () => {
    const seriesRes = await request<SeriesDto>('POST', '/appointment-series', {
      shopId: corner.id,
      serviceId: haircut.id,
      staffId: jordan.id,
      start: '2027-05-04T16:00:00.000Z', // 12:00 EDT
      everyWeeks: 1,
      count: 3,
      customerName: 'Single Cancel Test',
      customerPhone: '+15550005555',
    });
    assert.equal(seriesRes.status, 201);
    trackSeries(seriesRes.body);

    const middleId = seriesRes.body.occurrences[1].id;
    const cancelRes = await request<AppointmentDto>('POST', `/appointments/${middleId}/cancel`);
    assert.equal(cancelRes.status, 200);
    assert.equal(cancelRes.body.status, 'cancelled');

    // Sibling occurrences remain booked in DB
    const dbOccurrences = await prisma.appointment.findMany({
      where: { seriesId: seriesRes.body.id },
      orderBy: { startAt: 'asc' },
    });
    assert.deepEqual(
      dbOccurrences.map((o) => o.status),
      ['booked', 'cancelled', 'booked'],
    );
  });

  it('cancels series occurrences on or after from date without cancelling earlier or non-series appointments', async () => {
    const seriesRes = await request<SeriesDto>('POST', '/appointment-series', {
      shopId: corner.id,
      serviceId: haircut.id,
      staffId: jordan.id,
      start: '2027-06-01T14:00:00.000Z', // 10:00 EDT
      everyWeeks: 1,
      count: 4,
      customerName: 'Series Cancel User',
      customerPhone: '+15550006666',
    });
    assert.equal(seriesRes.status, 201);
    trackSeries(seriesRes.body);

    // Book a standalone appointment for the same staff on the exact same day as occurrence #3
    const standaloneRes = await request<AppointmentDto>('POST', '/appointments', {
      shopId: corner.id,
      serviceId: beardTrim.id,
      staffId: jordan.id,
      start: '2027-06-15T15:00:00.000Z', // 11:00 EDT
      customerName: 'Standalone User',
      customerPhone: '+15550006667',
    });
    assert.equal(standaloneRes.status, 201);
    trackAppointment(standaloneRes.body.id);

    // Cancel series from 2027-06-15 (occurrence #3)
    const cancelRes = await request<SeriesDto>('POST', `/appointment-series/${seriesRes.body.id}/cancel`, {
      from: '2027-06-15',
    });
    assert.equal(cancelRes.status, 200);
    assert.equal(cancelRes.body.id, seriesRes.body.id);
    assert.deepEqual(
      cancelRes.body.occurrences.map((o) => o.status),
      ['booked', 'booked', 'cancelled', 'cancelled'],
    );

    // Idempotent repeat cancel
    const repeatRes = await request<SeriesDto>('POST', `/appointment-series/${seriesRes.body.id}/cancel`, {
      from: '2027-06-15',
    });
    assert.equal(repeatRes.status, 200);
    assert.deepEqual(
      repeatRes.body.occurrences.map((o) => o.status),
      ['booked', 'booked', 'cancelled', 'cancelled'],
    );

    // Standalone appointment must NOT be cancelled
    const standaloneDb = await prisma.appointment.findUnique({ where: { id: standaloneRes.body.id } });
    assert.equal(standaloneDb?.status, 'booked');
  });

  it('prevents double booking under concurrent single-booking requests for the same staff', async () => {
    const targetStart = '2027-07-06T14:00:00.000Z'; // 10:00 EDT (30 min)
    const overlappingStart = '2027-07-06T14:15:00.000Z'; // 10:15 EDT (overlaps 10:00–10:30)

    const requests = Array.from({ length: 12 }, (_, idx) =>
      request<AppointmentDto>('POST', '/appointments', {
        shopId: corner.id,
        serviceId: haircut.id,
        staffId: jordan.id,
        start: idx % 2 === 0 ? targetStart : overlappingStart,
        customerName: `Race User ${idx}`,
        customerPhone: `+15550007${String(idx).padStart(3, '0')}`,
      }),
    );

    const results = await Promise.all(requests);
    const succeeded = results.filter((r) => r.status === 201);
    const conflicted = results.filter((r) => r.status === 409);

    for (const r of succeeded) {
      trackAppointment(r.body.id);
    }

    assert.equal(succeeded.length, 1);
    assert.equal(conflicted.length, 11);
  });

  it('prevents overlapping bookings under concurrent single + series requests for the same staff', async () => {
    // 2027-07-13 10:00 EDT (week 1), 2027-07-20 10:00 EDT (week 2), 2027-07-27 10:00 EDT (week 3)
    const seriesReqs = Array.from({ length: 5 }, (_, idx) =>
      request<SeriesDto>('POST', '/appointment-series', {
        shopId: corner.id,
        serviceId: haircut.id,
        staffId: jordan.id,
        start: '2027-07-13T14:00:00.000Z',
        everyWeeks: 1,
        count: 3,
        customerName: `Series Race ${idx}`,
        customerPhone: `+1555000810${idx}`,
      }),
    );
    const singleReqs = Array.from({ length: 5 }, (_, idx) =>
      request<AppointmentDto>('POST', '/appointments', {
        shopId: corner.id,
        serviceId: haircut.id,
        staffId: jordan.id,
        start: '2027-07-20T14:00:00.000Z', // collides with occurrence #2
        customerName: `Single Race ${idx}`,
        customerPhone: `+1555000820${idx}`,
      }),
    );

    const [seriesResults, singleResults] = await Promise.all([Promise.all(seriesReqs), Promise.all(singleReqs)]);
    const seriesWins = seriesResults.filter((r) => r.status === 201);
    const singleWins = singleResults.filter((r) => r.status === 201);

    for (const r of seriesWins) trackSeries(r.body);
    for (const r of singleWins) trackAppointment(r.body.id);

    // Either 1 series won (and 0 singles) OR 1 single won (and 0 series)
    assert.equal(seriesWins.length + singleWins.length, 1);
    assert.equal(
      seriesResults.filter((r) => r.status === 409).length + singleResults.filter((r) => r.status === 409).length,
      9,
    );
  });

  it('assigns distinct staff without double booking under concurrent any-staff requests', async () => {
    // Tuesday 2027-08-03 11:00 EDT = 15:00Z — all 3 Corner Barbers staff (Alex, Sam, Jordan) work Tuesdays at 11:00
    const requests = Array.from({ length: 6 }, (_, idx) =>
      request<AppointmentDto>('POST', '/appointments', {
        shopId: corner.id,
        serviceId: haircut.id,
        start: '2027-08-03T15:00:00.000Z',
        customerName: `Any Staff ${idx}`,
        customerPhone: `+1555000900${idx}`,
      }),
    );

    const results = await Promise.all(requests);
    const succeeded = results.filter((r) => r.status === 201);
    const conflicted = results.filter((r) => r.status === 409);

    for (const r of succeeded) trackAppointment(r.body.id);

    assert.equal(succeeded.length, 3);
    assert.equal(conflicted.length, 3);
    assert.equal(new Set(succeeded.map((r) => r.body.staffId)).size, 3);
  });

  it('validates DTO bounds and returns 404 for unknown series on cancel', async () => {
    const badEveryWeeks = await request('POST', '/appointment-series', {
      shopId: corner.id,
      serviceId: haircut.id,
      staffId: jordan.id,
      start: '2027-09-07T14:00:00.000Z',
      everyWeeks: 5,
      count: 3,
      customerName: 'Bad Weeks',
      customerPhone: '+15550009991',
    });
    assert.equal(badEveryWeeks.status, 400);

    const badCount = await request('POST', '/appointment-series', {
      shopId: corner.id,
      serviceId: haircut.id,
      staffId: jordan.id,
      start: '2027-09-07T14:00:00.000Z',
      everyWeeks: 1,
      count: 1,
      customerName: 'Bad Count',
      customerPhone: '+15550009992',
    });
    assert.equal(badCount.status, 400);

    const notFound = await request('POST', '/appointment-series/00000000-0000-0000-0000-000000000000/cancel', {
      from: '2027-09-07',
    });
    assert.equal(notFound.status, 404);
  });

  it('computes 14-day availability quickly for large Luxe Salon', async () => {
    const luxeHaircut = luxe.services.find((s) => s.name === 'Haircut');
    assert.ok(luxeHaircut);

    const startedAt = performance.now();
    const res = await request<DayAvailabilityDto[]>(
      'GET',
      `/shops/${luxe.id}/availability?serviceId=${luxeHaircut.id}&date=2026-12-14&days=14`,
    );
    const elapsedMs = performance.now() - startedAt;

    assert.equal(res.status, 200);
    assert.equal(res.body.length, 14);
    assert.ok(elapsedMs < 1500, `Expected Luxe Salon 14-day availability < 1500ms, got ${Math.round(elapsedMs)}ms`);
  });
});
