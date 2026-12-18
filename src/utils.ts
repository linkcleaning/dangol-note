import type { Customer, CustomerStatus, Settings } from './types';

const DAY = 24 * 60 * 60 * 1000;

/* ---------------- 날짜 (현지 날짜 기준, 시간대 밀림 방지) ---------------- */

export function toDateStr(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function todayStr(): string {
  return toDateStr(new Date());
}

function toUTC(s: string): number {
  const [y, m, d] = s.split('-').map(Number);
  return Date.UTC(y, (m || 1) - 1, d || 1);
}

/** b - a (일) */
export function daysBetween(a: string, b: string): number {
  return Math.round((toUTC(b) - toUTC(a)) / DAY);
}

export function addDays(s: string, n: number): string {
  const t = new Date(toUTC(s) + n * DAY);
  const y = t.getUTCFullYear();
  const m = String(t.getUTCMonth() + 1).padStart(2, '0');
  const d = String(t.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function isValidDateStr(s: unknown): s is string {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(toUTC(s));
}

export function formatKDate(s: string): string {
  if (!isValidDateStr(s)) return '-';
  const [y, m, d] = s.split('-').map(Number);
  const thisYear = new Date().getFullYear();
  return y === thisYear ? `${m}월 ${d}일` : `${y}. ${m}. ${d}.`;
}

/* ---------------- 상태 계산 ---------------- */

export const SOON_DAYS = 3;
/** 연락했는데 이 기간 동안 방문이 없으면 다시 '연락할 고객'에 올림 */
export const RECONTACT_DAYS = 7;

export function getStatus(c: Customer, today: string): CustomerStatus {
  const daysSince = daysBetween(c.lastVisit, today);
  const dueDate = addDays(c.lastVisit, c.cycleDays);
  const daysLeft = daysBetween(today, dueDate);
  const level =
    daysLeft < 0 ? 'overdue' : daysLeft === 0 ? 'today' : daysLeft <= SOON_DAYS ? 'soon' : 'ok';
  // 연락 가능 시점(도래일 - SOON_DAYS) 이후에 연락했다면 이번 주기는 연락 완료로 본다
  const contactWindowStart = addDays(dueDate, -SOON_DAYS);
  const contacted =
    !!c.lastContactedAt &&
    c.lastContactedAt >= contactWindowStart &&
    c.lastContactedAt >= c.lastVisit &&
    daysBetween(c.lastContactedAt, today) < RECONTACT_DAYS;
  return {
    daysSince,
    daysLeft,
    dueDate,
    level,
    needsContact: daysLeft <= 0 && !contacted,
    contacted,
  };
}

/** 급한 순서: 많이 지난 고객 → 오늘 → 곧 → 여유 */
export function byUrgency(today: string) {
  return (a: Customer, b: Customer) => {
    const sa = getStatus(a, today);
    const sb = getStatus(b, today);
    if (sa.needsContact !== sb.needsContact) return sa.needsContact ? -1 : 1;
    if (sa.daysLeft !== sb.daysLeft) return sa.daysLeft - sb.daysLeft;
    return a.name.localeCompare(b.name, 'ko');
  };
}

export function statusLabel(s: CustomerStatus): string {
  if (s.daysLeft < 0) return `${-s.daysLeft}일 지남`;
  if (s.daysLeft === 0) return '오늘 연락';
  return `D-${s.daysLeft}`;
}

/* ---------------- 전화번호 ---------------- */

export function onlyDigits(s: string): string {
  return s.replace(/\D/g, '');
}

export function formatPhone(s: string): string {
  const d = onlyDigits(s);
  if (d.startsWith('02')) {
    if (d.length <= 2) return d;
    if (d.length <= 5) return `${d.slice(0, 2)}-${d.slice(2)}`;
    if (d.length <= 9) return `${d.slice(0, 2)}-${d.slice(2, 5)}-${d.slice(5)}`;
    return `${d.slice(0, 2)}-${d.slice(2, 6)}-${d.slice(6, 10)}`;
  }
  if (d.length <= 3) return d;
  if (d.length <= 6) return `${d.slice(0, 3)}-${d.slice(3)}`;
  if (d.length <= 10) return `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`;
  return `${d.slice(0, 3)}-${d.slice(3, 7)}-${d.slice(7, 11)}`;
}

/* ---------------- 메시지 ---------------- */

const DEFAULT_TEMPLATE_TEXT =
  '[{매장명}] {고객명}님, 지난번 {서비스} 관리 받으신 지 {일수}일이 지났습니다. 점검 예약 도와드릴까요?';

export const TEMPLATE_TOKENS = ['{매장명}', '{고객명}', '{서비스}', '{일수}', '{최근방문일}'] as const;

export function fillTemplate(settings: Settings, c: Customer, today: string): string {
  const days = Math.max(0, daysBetween(c.lastVisit, today));
  const template = settings.template.trim() ? settings.template : DEFAULT_TEMPLATE_TEXT;
  return template
    .split('{매장명}').join(settings.shopName || '')
    .split('{고객명}').join(c.name)
    .split('{서비스}').join(c.service || '')
    .split('{일수}').join(String(days))
    .split('{최근방문일}').join(formatKDate(c.lastVisit));
}

function isIOS(): boolean {
  const ua = navigator.userAgent;
  return (
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

/** 기본 문자 앱을 여는 링크 (iOS는 &body=, 안드로이드는 ?body=) */
export function smsHref(phone: string, body: string): string {
  const num = onlyDigits(phone);
  const sep = isIOS() ? '&' : '?';
  return `sms:${num}${sep}body=${encodeURIComponent(body)}`;
}

export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* 아래 대체 방식 시도 */
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-1000px';
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

/* ---------------- 백업 / 복원 ---------------- */

export function newId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * 휴대폰: 공유 시트(파일 앱 저장·카카오톡 나에게 보내기 등)로 저장
 * PC 또는 공유 미지원: 일반 다운로드
 */
export async function saveFile(filename: string, content: string, mime: string): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || navigator.maxTouchPoints > 1;
  if (isMobile && typeof File !== 'undefined' && navigator.canShare) {
    try {
      const file = new File([content], filename, { type: mime });
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: filename });
        return 'shared';
      }
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return 'cancelled';
      /* 공유 실패 시 다운로드로 대체 */
    }
  }
  downloadFile(filename, content, mime);
  return 'downloaded';
}

export function downloadFile(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function csvCell(v: string | number): string {
  const s = String(v ?? '');
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function customersToCSV(list: Customer[], today: string): string {
  const header = ['고객명', '연락처', '최근 방문일', '관리 주기(일)', '다음 연락일', '경과일', '서비스', '메모', '마지막 연락일'];
  const rows = list.map((c) => {
    const s = getStatus(c, today);
    return [
      c.name,
      formatPhone(c.phone),
      c.lastVisit,
      c.cycleDays,
      s.dueDate,
      s.daysSince,
      c.service,
      c.memo,
      c.lastContactedAt ?? '',
    ].map(csvCell).join(',');
  });
  // 엑셀에서 한글이 깨지지 않도록 BOM 추가
  return '﻿' + [header.join(','), ...rows].join('\r\n');
}

/** 가져온 JSON을 안전한 Customer 배열로 정리 */
export function normalizeImported(data: unknown): Customer[] {
  const arr: unknown[] = Array.isArray(data)
    ? data
    : data && typeof data === 'object' && Array.isArray((data as { customers?: unknown }).customers)
      ? (data as { customers: unknown[] }).customers
      : [];
  const today = todayStr();
  const out: Customer[] = [];
  for (const raw of arr) {
    if (!raw || typeof raw !== 'object') continue;
    const r = raw as Record<string, unknown>;
    const name = typeof r.name === 'string' ? r.name.trim() : '';
    const phone = typeof r.phone === 'string' ? onlyDigits(r.phone) : '';
    if (!name || !phone) continue;
    const cycle = Number(r.cycleDays);
    out.push({
      id: typeof r.id === 'string' && r.id ? r.id : newId(),
      name,
      phone,
      lastVisit: isValidDateStr(r.lastVisit) ? r.lastVisit : today,
      cycleDays: Number.isFinite(cycle) && cycle > 0 ? Math.round(cycle) : 30,
      service: typeof r.service === 'string' ? r.service : '',
      memo: typeof r.memo === 'string' ? r.memo : '',
      lastContactedAt: isValidDateStr(r.lastContactedAt) ? r.lastContactedAt : undefined,
      createdAt: typeof r.createdAt === 'string' ? r.createdAt : new Date().toISOString(),
    });
  }
  return out;
}

export function sampleCustomers(): Customer[] {
  const t = todayStr();
  const now = new Date().toISOString();
  return [
    { id: newId(), name: '김민지', phone: '01012345678', lastVisit: addDays(t, -35), cycleDays: 30, service: '속눈썹 연장', memo: 'C컬 선호', createdAt: now },
    { id: newId(), name: '박서준', phone: '01098765432', lastVisit: addDays(t, -60), cycleDays: 60, service: '에어컨 청소', memo: '오전 방문 희망', createdAt: now },
    { id: newId(), name: '이하늘', phone: '01055556666', lastVisit: addDays(t, -28), cycleDays: 30, service: '네일', memo: '', createdAt: now },
    { id: newId(), name: '최도윤', phone: '01022223333', lastVisit: addDays(t, -10), cycleDays: 90, service: '정기 점검', memo: '', createdAt: now },
  ];
}

/* ---------------- 엑셀(CSV) 가져오기 ---------------- */

function parseCSVRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const t = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (quoted) {
      if (ch === '"' && t[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && t[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim()));
}

/** 엑셀 날짜(2026-1-5, 2026.01.05, 2026/1/5)를 YYYY-MM-DD로 */
function normalizeDate(s: string): string | undefined {
  const m = s.trim().match(/^(\d{4})[-./ ]\s*(\d{1,2})[-./ ]\s*(\d{1,2})/);
  if (!m) return undefined;
  const v = `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  return isValidDateStr(v) ? v : undefined;
}

/**
 * 엑셀에서 '다른 이름으로 저장 → CSV UTF-8'로 저장한 고객 목록을 읽음.
 * 첫 줄 제목에 '이름(고객명)', '연락처(전화번호)'가 있으면 되고,
 * '최근 방문일', '관리 주기', '서비스', '메모' 칸은 있으면 함께 가져옴.
 */
export function customersFromCSV(text: string): Customer[] {
  const rows = parseCSVRows(text);
  if (rows.length < 2) return [];
  const head = rows[0].map((h) => h.replace(/\s/g, ''));
  const find = (...keys: string[]) => head.findIndex((h) => keys.some((k) => h.includes(k)));
  const iName = find('고객명', '이름', '성명');
  const iPhone = find('연락처', '전화', '휴대폰', '핸드폰');
  const iVisit = find('최근방문', '방문일', '이용일');
  const iCycle = find('주기');
  const iService = find('서비스', '시술', '품목');
  const iMemo = find('메모', '비고');
  if (iName < 0 || iPhone < 0) return [];
  const today = todayStr();
  const now = new Date().toISOString();
  const out: Customer[] = [];
  for (const r of rows.slice(1)) {
    const name = (r[iName] ?? '').trim();
    const phone = onlyDigits(r[iPhone] ?? '');
    if (!name || phone.length < 9) continue;
    const cycle = parseInt(onlyDigits(iCycle >= 0 ? r[iCycle] ?? '' : ''), 10);
    const visit = iVisit >= 0 ? normalizeDate(r[iVisit] ?? '') : undefined;
    out.push({
      id: newId(),
      name,
      phone,
      lastVisit: visit && visit <= today ? visit : today,
      cycleDays: cycle > 0 && cycle <= 3650 ? cycle : 30,
      service: iService >= 0 ? (r[iService] ?? '').trim() : '',
      memo: iMemo >= 0 ? (r[iMemo] ?? '').trim() : '',
      createdAt: now,
    });
  }
  return out;
}

/** 같은 전화번호는 기존 고객 정보를 새 정보로 바꾸고, 새 번호는 추가 (기존 고객은 절대 지우지 않음) */
export function mergeByPhone(current: Customer[], incoming: Customer[]): Customer[] {
  const result = [...current];
  const index = new Map<string, number>();
  result.forEach((c, i) => {
    const key = onlyDigits(c.phone);
    if (!index.has(key)) index.set(key, i);
  });
  for (const c of incoming) {
    const key = onlyDigits(c.phone);
    // 번호와 이름이 모두 같은 고객을 먼저 찾고, 없으면 번호만 같은 고객
    const exact = result.findIndex((r) => onlyDigits(r.phone) === key && r.name === c.name);
    const i = exact >= 0 ? exact : index.get(key);
    if (i === undefined) {
      index.set(key, result.length);
      result.push(c);
    } else {
      const prev = result[i];
      result[i] = { ...c, id: prev.id, createdAt: prev.createdAt, lastContactedAt: c.lastContactedAt ?? prev.lastContactedAt };
    }
  }
  return result;
}
