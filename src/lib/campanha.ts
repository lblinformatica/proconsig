export function toYMD(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getEasterDate(year: number): Date {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(year, month - 1, day);
}

function addDays(date: Date, days: number): Date {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
}

export function getBrazilianNationalHolidays(year: number): Set<string> {
  const holidays = new Set<string>([
    `${year}-01-01`, // Confraternização Universal
    `${year}-04-21`, // Tiradentes
    `${year}-05-01`, // Dia do Trabalho
    `${year}-09-07`, // Independência do Brasil
    `${year}-10-12`, // Nossa Senhora Aparecida
    `${year}-11-02`, // Finados
    `${year}-11-15`, // Proclamação da República
    `${year}-11-20`, // Consciência Negra
    `${year}-12-25`  // Natal
  ]);
  const easter = getEasterDate(year);
  holidays.add(toYMD(addDays(easter, -48))); // Segunda de Carnaval
  holidays.add(toYMD(addDays(easter, -47))); // Terça de Carnaval
  holidays.add(toYMD(addDays(easter, -2)));  // Sexta-Feira Santa
  holidays.add(toYMD(addDays(easter, 60)));  // Corpus Christi
  return holidays;
}

export function getNthBusinessDayOfMonth(year: number, month: number, n: number): Date {
  const lastDay = new Date(year, month + 1, 0).getDate();
  const holidays = getBrazilianNationalHolidays(year);
  let count = 0;

  for (let day = 1; day <= lastDay; day++) {
    const d = new Date(year, month, day);
    const dow = d.getDay();
    if (dow !== 0 && dow !== 6 && !holidays.has(toYMD(d))) {
      count++;
      if (count === n) return d;
    }
  }
  return new Date(year, month, lastDay);
}

export function getCampaignPeriod(refDate: Date = new Date()): { startYmd: string; endYmd: string } {
  const year = refDate.getFullYear();
  const month = refDate.getMonth();
  const todayYmd = toYMD(refDate);
  const seventhCurrent = getNthBusinessDayOfMonth(year, month, 7);

  if (todayYmd < toYMD(seventhCurrent)) {
    const prevDate = new Date(year, month - 1, 1);
    const start = getNthBusinessDayOfMonth(prevDate.getFullYear(), prevDate.getMonth(), 7);
    return { startYmd: toYMD(start), endYmd: toYMD(seventhCurrent) };
  }

  const nextDate = new Date(year, month + 1, 1);
  const end = getNthBusinessDayOfMonth(nextDate.getFullYear(), nextDate.getMonth(), 7);
  return { startYmd: toYMD(seventhCurrent), endYmd: toYMD(end) };
}

export function calcularDiasUteisPeriodo(
  startYmd: string,
  endYmd: string,
  onlyRemainingFromToday: boolean = true,
  refDate: Date = new Date()
): number {
  if (!startYmd || !endYmd) return 0;
  const todayYmd = toYMD(refDate);
  const effectiveStartYmd = onlyRemainingFromToday && todayYmd > startYmd ? todayYmd : startYmd;
  if (effectiveStartYmd > endYmd) return 0;

  const [sy, sm, sd] = effectiveStartYmd.split('-').map(Number);
  const [ey, em, ed] = endYmd.split('-').map(Number);
  const cursor = new Date(sy, sm - 1, sd);
  const end = new Date(ey, em - 1, ed);

  const holidayCache = new Map<number, Set<string>>();
  let count = 0;

  while (cursor <= end) {
    const y = cursor.getFullYear();
    if (!holidayCache.has(y)) {
      holidayCache.set(y, getBrazilianNationalHolidays(y));
    }
    const dow = cursor.getDay();
    if (dow !== 0 && dow !== 6 && !holidayCache.get(y)!.has(toYMD(cursor))) {
      count++;
    }
    cursor.setDate(cursor.getDate() + 1);
  }
  return count;
}

