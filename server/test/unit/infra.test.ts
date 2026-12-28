/** The AWS template repeats a few things the code decides (D57); a change to one must reach the other. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { JOBS } from '../../src/jobs.js';

const file = (path: string) => readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8');
const template = file('infra/app.yaml');

describe('infra/app.yaml', () => {
  it('schedules every job, the daily ones at their Beijing hour', () => {
    const scheduled = [
      ...template.matchAll(
        /ScheduleExpression: (.+)\n(?:\s+ScheduleExpressionTimezone: (.+)\n)?[^]*?"name":"([^"]+)"/g,
      ),
    ].map(([, when, zone, name]) => ({ name, when, zone }));
    expect(scheduled.map((s) => s.name).sort()).toEqual(JOBS.map((j) => j.name).sort());
    for (const { name, schedule } of JOBS) {
      if (!('dailyAtBeijingHour' in schedule)) continue;
      expect(scheduled.find((s) => s.name === name)).toMatchObject({
        when: `cron(0 ${schedule.dailyAtBeijingHour} * * ? *)`,
        zone: 'Asia/Shanghai',
      });
    }
  });

  it('sends the same Content-Security-Policy as nginx', () => {
    const nginx = /Content-Security-Policy "([^"]+)"/.exec(
      file('web/nginx/security-headers.conf'),
    )?.[1];
    const cloudFront = /ContentSecurityPolicy: ["'](default-src.+)["']$/m
      .exec(template)?.[1]
      ?.replaceAll("''", "'");
    expect(cloudFront).toBe(nginx);
  });
});
