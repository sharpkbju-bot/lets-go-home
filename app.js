(() => {
  'use strict';

  const APP_VERSION = '2.50';
  const STORAGE_KEY = 'letsGoHome_v1_data';
  const STANDARD_DAY_MINUTES = 480; // 8시간
  const HALF_DAY_MINUTES = 240;     // 4시간
  const MIN_CLOCK_IN_MINUTES = 480; // 오전 08:00
  const STAY_LONG_THRESHOLD_MINUTES = 540; // 체류 9시간
  const MIN_BREAK_SHORT_MINUTES = 30;      // 체류 9시간 미만 최소 휴식 30분
  const MIN_BREAK_LONG_MINUTES = 60;       // 체류 9시간 이상 최소 휴식 60분
  const DEFAULT_MANDATORY_HOURS = 160;
  const DEFAULT_ANNUAL_LEAVE = 15;

  // 의무 근로 시간에서 차감되는 휴가 시간 (분)
  const LEAVE_MANDATORY_DEDUCTION_MINUTES = {
    '': 0,
    '연차': 480,
    '휴가': 480,
    '공가': 480,
    '특별 휴가': 0,
    '오전 반차': 240,
    '오후 반차': 240,
    '반차': 240
  };

  // 연차 차감 일수 (공가·특별 휴가는 연차에서 제외 -> 0, 반차는 0.5)
  const LEAVE_DEDUCTION_DAYS = {
    '': 0,
    '연차': 1,
    '휴가': 1,
    '오전 반차': 0.5,
    '오후 반차': 0.5,
    '반차': 0.5,
    '공가': 0,
    '특별 휴가': 0
  };

  const WEEKDAYS_KO = ['일', '월', '화', '수', '목', '금', '토'];
  const WEEKDAYS_EN = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

  const THEME_META = {
    light: { label: '클린 라이트', mode: 'light', themeColor: '#EEF4FC' },
    snow: { label: '퓨어 스노우', mode: 'light', themeColor: '#FFFFFF' },
    cream: { label: '웜 크림', mode: 'light', themeColor: '#FFFDF8' },
    rose: { label: '블라썸 화이트', mode: 'light', themeColor: '#FFF9FB' },
    navy: { label: '네이비 블루', mode: 'dark', themeColor: '#0B1636' },
    emerald: { label: '에메랄드 그린', mode: 'dark', themeColor: '#071E19' },
    purple: { label: '미드나잇 퍼플', mode: 'dark', themeColor: '#140D2E' },
    charcoal: { label: '차콜 다크', mode: 'dark', themeColor: '#0B0D12' }
  };

  // ---------- 2025 ~ 2035 대한민국 법정공휴일 + 대체공휴일 + 근로자의 날(5/1) ----------

  const KOREAN_LUNAR_HOLIDAYS = {
    2025: { seollal: '2025-01-29', buddha: '2025-05-05', chuseok: '2025-10-06', extra: ['2025-01-27', '2025-06-03'] },
    2026: { seollal: '2026-02-17', buddha: '2026-05-24', chuseok: '2026-09-25', extra: ['2026-06-03'] },
    2027: { seollal: '2027-02-07', buddha: '2027-05-13', chuseok: '2027-09-15', extra: [] },
    2028: { seollal: '2028-01-27', buddha: '2028-05-02', chuseok: '2028-10-03', extra: ['2028-04-12'] },
    2029: { seollal: '2029-02-13', buddha: '2029-05-20', chuseok: '2029-09-22', extra: [] },
    2030: { seollal: '2030-02-03', buddha: '2030-05-09', chuseok: '2030-09-12', extra: ['2030-06-05'] },
    2031: { seollal: '2031-01-23', buddha: '2031-05-28', chuseok: '2031-10-01', extra: [] },
    2032: { seollal: '2032-02-11', buddha: '2032-05-16', chuseok: '2032-09-19', extra: ['2032-04-14'] },
    2033: { seollal: '2033-01-31', buddha: '2033-05-06', chuseok: '2033-09-08', extra: [] },
    2034: { seollal: '2034-02-19', buddha: '2034-05-25', chuseok: '2034-09-27', extra: ['2034-06-07'] },
    2035: { seollal: '2035-02-08', buddha: '2035-05-15', chuseok: '2035-09-16', extra: [] }
  };

  const holidayCacheByYear = new Map();

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function toDateKey(year, monthIndex, day) {
    return `${year}-${pad2(monthIndex + 1)}-${pad2(day)}`;
  }

  function toMonthKey(year, monthIndex) {
    return `${year}-${pad2(monthIndex + 1)}`;
  }

  function shiftDateKey(dateKey, deltaDays) {
    const [y, m, d] = dateKey.split('-').map(Number);
    const dt = new Date(y, m - 1, d + deltaDays);
    return toDateKey(dt.getFullYear(), dt.getMonth(), dt.getDate());
  }

  function getDayOfWeekFromKey(dateKey) {
    const [y, m, d] = dateKey.split('-').map(Number);
    return new Date(y, m - 1, d).getDay();
  }

  function getKoreanHolidaysForYear(year) {
    if (holidayCacheByYear.has(year)) {
      return holidayCacheByYear.get(year);
    }

    const statutorySet = new Set();
    const statutoryCounts = new Map();

    const addStatutory = (key) => {
      statutorySet.add(key);
      statutoryCounts.set(key, (statutoryCounts.get(key) || 0) + 1);
    };

    // 1. 고정 양력 법정공휴일
    const fixedSubTargets = [
      `${year}-03-01`, // 삼일절
      `${year}-05-05`, // 어린이날
      `${year}-08-15`, // 광복절
      `${year}-10-03`, // 개천절
      `${year}-10-09`, // 한글날
      `${year}-12-25`  // 기독탄신일
    ];
    addStatutory(`${year}-01-01`); // 신정 (대체공휴일 미적용)
    addStatutory(`${year}-06-06`); // 현충일 (대체공휴일 미적용)
    fixedSubTargets.forEach(addStatutory);

    // 2. 음력 법정공휴일 (2025~2035) 및 선거일/임시공휴일
    const lunarInfo = KOREAN_LUNAR_HOLIDAYS[year];
    let seollalSpan = [];
    let chuseokSpan = [];
    if (lunarInfo) {
      seollalSpan = [
        shiftDateKey(lunarInfo.seollal, -1),
        lunarInfo.seollal,
        shiftDateKey(lunarInfo.seollal, 1)
      ];
      seollalSpan.forEach(addStatutory);

      addStatutory(lunarInfo.buddha);

      chuseokSpan = [
        shiftDateKey(lunarInfo.chuseok, -1),
        lunarInfo.chuseok,
        shiftDateKey(lunarInfo.chuseok, 1)
      ];
      chuseokSpan.forEach(addStatutory);

      (lunarInfo.extra || []).forEach(addStatutory);
    }

    // 3. 법정 대체공휴일 계산 (공휴일에 관한 법률 기준)
    const processedOverlapKeys = new Set();

    const addNextSubstitute = (fromKey) => {
      let cursor = shiftDateKey(fromKey, 1);
      for (let i = 0; i < 14; i++) {
        const dow = getDayOfWeekFromKey(cursor);
        if (dow !== 0 && dow !== 6 && !statutorySet.has(cursor)) {
          statutorySet.add(cursor);
          return cursor;
        }
        cursor = shiftDateKey(cursor, 1);
      }
      return null;
    };

    const singleSubCandidates = [...fixedSubTargets];
    if (lunarInfo && lunarInfo.buddha) {
      singleSubCandidates.push(lunarInfo.buddha);
    }

    singleSubCandidates.forEach((key) => {
      const dow = getDayOfWeekFromKey(key);
      const isOverlap = (statutoryCounts.get(key) || 0) > 1;
      if (isOverlap) {
        if (!processedOverlapKeys.has(key)) {
          processedOverlapKeys.add(key);
          addNextSubstitute(key);
        }
      } else if (dow === 0 || dow === 6) {
        addNextSubstitute(key);
      }
    });

    // 설날·추석 3일 연휴: 일요일 또는 다른 공휴일과 겹치면 대체공휴일
    [seollalSpan, chuseokSpan].forEach((span) => {
      if (span.length === 0) return;
      let needsSub = false;
      for (const key of span) {
        const dow = getDayOfWeekFromKey(key);
        const isOverlap = (statutoryCounts.get(key) || 0) > 1;
        if (isOverlap) {
          if (!processedOverlapKeys.has(key)) {
            processedOverlapKeys.add(key);
            needsSub = true;
          }
        } else if (dow === 0) {
          needsSub = true;
        }
      }
      if (needsSub) {
        addNextSubstitute(span[span.length - 1]);
      }
    });

    // 4. 근로자의 날 (5월 1일) 공휴일 포함
    const finalSet = new Set(statutorySet);
    finalSet.add(`${year}-05-01`);

    holidayCacheByYear.set(year, finalSet);
    return finalSet;
  }

  /**
   * 의무 근로 시간 자동 계산:
   * A = 공휴일(토/일 + 법정·대체공휴일 + 근로자의 날) 제외 월 평일 근무일수 × 8시간
   * B = Math.floor((월 총 일수 ÷ 7) × 40)
   * 결과 = Math.min(A, B)
   */
  function computeAutoMandatoryHours(year, monthIndex) {
    const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
    const holidays = getKoreanHolidaysForYear(year);
    let weekdayWorkDays = 0;

    for (let d = 1; d <= daysInMonth; d++) {
      const dow = new Date(year, monthIndex, d).getDay();
      const key = toDateKey(year, monthIndex, d);
      if (dow !== 0 && dow !== 6 && !holidays.has(key)) {
        weekdayWorkDays += 1;
      }
    }

    const hoursA = weekdayWorkDays * 8;
    const hoursB = Math.floor((daysInMonth / 7) * 40);
    const recommendedHours = Math.min(hoursA, hoursB);

    return {
      weekdayWorkDays,
      daysInMonth,
      hoursA,
      hoursB,
      recommendedHours
    };
  }

  // ---------- Pure Utility & Calculation Functions ----------

  function getTodayDate() {
    const now = new Date();
    return {
      year: now.getFullYear(),
      monthIndex: now.getMonth(),
      day: now.getDate(),
      key: toDateKey(now.getFullYear(), now.getMonth(), now.getDate())
    };
  }

  function parseDateKey(dateKey) {
    const [y, m, d] = dateKey.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    return { year: y, monthIndex: m - 1, day: d, dayOfWeek: dt.getDay() };
  }

  function parseTimeToMinutes(hhmm) {
    if (!hhmm || !/^\d{2}:\d{2}$/.test(hhmm)) return null;
    const [h, m] = hhmm.split(':').map(Number);
    if (h < 0 || h > 23 || m < 0 || m > 59) return null;
    return h * 60 + m;
  }

  function minutesToHHMM(totalMinutes) {
    const normalized = ((totalMinutes % 1440) + 1440) % 1440;
    const h = Math.floor(normalized / 60);
    const m = normalized % 60;
    return `${pad2(h)}:${pad2(m)}`;
  }

  /**
   * 출근 시간 보정: 오전 8시(08:00) 이전 입력은 무조건 08:00으로 세팅
   */
  function normalizeClockIn(hhmm) {
    const min = parseTimeToMinutes(hhmm);
    if (min === null) return '';
    if (min < MIN_CLOCK_IN_MINUTES) return '08:00';
    return hhmm;
  }

  function isBeforeEightAM(hhmm) {
    const min = parseTimeToMinutes(hhmm);
    return min !== null && min < MIN_CLOCK_IN_MINUTES;
  }

  function formatTimeWithAmPm(hhmm) {
    const min = parseTimeToMinutes(hhmm);
    if (min === null) return '--:--';
    const h24 = Math.floor(min / 60);
    const m = min % 60;
    const period = h24 < 12 ? '오전' : '오후';
    const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
    return `${period} ${pad2(h12)}:${pad2(m)}`;
  }

  function formatHoursMinutes(totalMinutes) {
    const safe = Math.max(0, Math.round(totalMinutes));
    const h = Math.floor(safe / 60);
    const m = safe % 60;
    if (h === 0) return `${m}분`;
    if (m === 0) return `${h}시간`;
    return `${h}시간 ${m}분`;
  }

  function formatHoursMinutesFull(totalMinutes) {
    const safe = Math.max(0, Math.round(totalMinutes));
    const h = Math.floor(safe / 60);
    const m = safe % 60;
    return `${h}시간 ${m}분`;
  }

  function formatSignedMinutes(diffMinutes) {
    const rounded = Math.round(diffMinutes);
    if (rounded === 0) return '0분';
    const sign = rounded > 0 ? '+' : '-';
    return `${sign}${formatHoursMinutes(Math.abs(rounded))}`;
  }

  function formatLeaveDays(days) {
    const clean = Math.round((Number(days) || 0) * 10) / 10;
    return `${clean}일`;
  }

  function sumNumbers(arr) {
    if (!Array.isArray(arr)) return 0;
    return arr.reduce((acc, v) => acc + (Number(v) || 0), 0);
  }

  function getBreakEntryMinutes(entry) {
    if (typeof entry === 'number') return Number.isFinite(entry) && entry > 0 ? entry : 0;
    if (entry && typeof entry === 'object') {
      const m = Number(entry.minutes);
      return Number.isFinite(m) && m > 0 ? m : 0;
    }
    return 0;
  }

  function sumBreaks(breaksArr) {
    if (!Array.isArray(breaksArr)) return 0;
    return breaksArr.reduce((acc, item) => acc + getBreakEntryMinutes(item), 0);
  }

  function sumOthers(othersArr) {
    if (!Array.isArray(othersArr)) return 0;
    return othersArr.reduce((acc, item) => acc + getBreakEntryMinutes(item), 0);
  }

  /**
   * 기타(근무 시간 인정) 항목별 체류 구간 중복 판별:
   * - 출·퇴근이 모두 있는 경우: [clockInMin, adjustedOut]과 겹치는 구간은 체류 시간에 이미 포함되어 있으므로
   *   이중 합산하지 않고(insideMinutes), 출근 전·퇴근 후 구간 및 분 직접 입력만 addedMinutes로 가산.
   * - 출근만 있는 경우(근무 중): clockInMin 이전 구간 및 분 직접 입력만 addedMinutes로 반영,
   *   clockInMin 이후 구간은 진행 중인 체류 시간 내 외근으로 간주해 이중 반영 방지.
   */
  function splitOtherMinutesByStay(othersArr, clockInMin, adjustedOut, nextDay = false) {
    if (!Array.isArray(othersArr) || othersArr.length === 0) {
      return { totalMinutes: 0, addedMinutes: 0, insideMinutes: 0 };
    }
    let totalMinutes = 0;
    let addedMinutes = 0;

    othersArr.forEach((entry) => {
      const mins = getBreakEntryMinutes(entry);
      if (mins <= 0) return;
      totalMinutes += mins;

      // 분 직접 입력 (숫자) -> 출근·퇴근 외 추가 외부 업무로 가산
      if (typeof entry === 'number' || !entry || typeof entry !== 'object' || !entry.start || !entry.end) {
        addedMinutes += mins;
        return;
      }

      const s = parseTimeToMinutes(entry.start);
      const e = parseTimeToMinutes(entry.end);
      if (s === null || e === null) {
        addedMinutes += mins;
        return;
      }

      let eAdj = e;
      if (eAdj < s) {
        if (nextDay) {
          eAdj += 1440;
        } else {
          addedMinutes += mins;
          return;
        }
      }
      const intervalLen = Math.max(0, eAdj - s);
      if (intervalLen === 0) return;

      // 출근 & 퇴근 모두 존재: [clockInMin, adjustedOut]과 겹치는 부분 제외
      if (clockInMin !== null && adjustedOut !== null) {
        let overlap = Math.max(0, Math.min(eAdj, adjustedOut) - Math.max(s, clockInMin));
        if (nextDay && adjustedOut > 1440) {
          const shiftedOverlap = Math.max(0, Math.min(eAdj + 1440, adjustedOut) - Math.max(s + 1440, clockInMin));
          overlap = Math.max(overlap, shiftedOverlap);
        }
        const outside = Math.max(0, intervalLen - overlap);
        addedMinutes += outside;
        return;
      }

      // 출근만 존재(근무 중): clockInMin 이전 구간만 추가 외부 업무로 반영
      if (clockInMin !== null) {
        const beforeClockIn = Math.max(0, Math.min(eAdj, clockInMin) - s);
        addedMinutes += beforeClockIn;
        return;
      }

      // 종일 외근·출장 (출·퇴근 미입력): 전체 시간 인정
      addedMinutes += mins;
    });

    const insideMinutes = Math.max(0, totalMinutes - addedMinutes);
    return { totalMinutes, addedMinutes, insideMinutes };
  }

  function formatBreakEntryLabel(entry) {
    if (entry && typeof entry === 'object' && entry.start && entry.end) {
      return `${entry.start}~${entry.end} (${entry.minutes}분)`;
    }
    return `${getBreakEntryMinutes(entry)}분`;
  }

  function computeBreakInterval(startHHMM, endHHMM, allowNextDay = false) {
    const sMin = parseTimeToMinutes(startHHMM);
    const eMin = parseTimeToMinutes(endHHMM);
    if (sMin === null || eMin === null) {
      return { valid: false, reason: 'incomplete', minutes: 0 };
    }
    let diff = eMin - sMin;
    if (diff < 0) {
      if (allowNextDay) {
        diff += 1440;
      } else {
        return { valid: false, reason: 'order', minutes: 0 };
      }
    }
    if (diff === 0) {
      return { valid: false, reason: 'zero', minutes: 0 };
    }
    return { valid: true, reason: null, minutes: diff };
  }

  function isFullDayLeave(leave) {
    return leave === '연차' || leave === '휴가' || leave === '공가' || leave === '특별 휴가';
  }

  function isSpecialLeave(leave) {
    return leave === '특별 휴가';
  }

  function isHalfDayLeave(leave) {
    return leave === '오전 반차' || leave === '오후 반차' || leave === '반차';
  }

  /**
   * 일일 업무 시간 계산 엔진 (v2.50):
   * - 출근 08:00 이전 -> 무조건 08:00 적용
   * - 기타(근무 시간 인정):
   *   * 출근~퇴근 사이 구간(중간 외근) -> 이미 체류 시간에 포함되므로 이중 합산 방지 (기록 유지)
   *   * 출근 전/퇴근 후 외부 업무 구간 & 분 직접 입력 -> 체류 시간에 추가 합산 (totalStay = 체류 + 추가 외부 업무)
   * - 일반 근무일 (출·퇴근 입력):
   *   * (체류 + 추가 외부 업무) 9시간(540분) 미만: 휴식 공제 = Math.max(30분, 휴식)
   *   * (체류 + 추가 외부 업무) 9시간(540분) 이상: 휴식 공제 = Math.max(60분, 휴식)
   *   * 실근무 = Math.max(0, (체류 + 추가 외부 업무) - 휴식 공제)
   * - 종일 외근·출장 (출·퇴근 미입력 & 기타 입력, 일반 근무일):
   *   * 무조건 9시간 이상 체류 로직 적용 -> 휴식 공제 = Math.max(60분, 휴식)
   *   * 실근무 = Math.max(0, 기타 합계 - 휴식 공제)
   * - 반차일(오전/오후 반차):
   *   * 의무 근로 시간에서 4시간 차감 (leaveDeductionMinutes = 240)
   *   * 체류 시간 무관하게 강제 30/60분 공제 없음 -> 입력한 휴식만 차감
   *   * 실근무 = Math.max(0, (체류 + 추가 외부 업무) - 휴식) (4시간 10분 등 초과 시 그대로 인정!)
   *   * 4시간(240분) 미만 시 isUnderHalfTarget = true
   * - 종일 휴가(연차/공가):
   *   * 의무 근로 시간에서 8시간 차감 (leaveDeductionMinutes = 480), 실근무 0분
   * - 특별 휴가:
   *   * 의무 근로 시간 차감 0분, 연차 차감 0일, 실근무 0분
   */
  function computeDayWork(record) {
    if (!record) {
      return {
        hasRecord: false,
        hasCompletedWork: false,
        inProgress: false,
        isFullLeave: false,
        isSpecialLeave: false,
        isHalfLeave: false,
        isFullDayExternal: false,
        leave: '',
        leaveDeductionMinutes: 0,
        targetMinutes: STANDARD_DAY_MINUTES,
        actualWorkMinutes: 0,
        totalMinutes: 0,
        stayMinutes: 0,
        totalStayMinutes: 0,
        rawBreakSum: 0,
        otherSum: 0,
        otherAddedMinutes: 0,
        otherInsideMinutes: 0,
        rawDeduction: 0,
        minDeductionRule: 0,
        effectiveDeduction: 0,
        deductionAutoAdjusted: false,
        deductionExceeded: false,
        effectiveBreak: 0,
        isUnderHalfTarget: false,
        expectedClockOut: null,
        expectedBreakNote: 0,
        invalidTimeOrder: false,
        negativeClamped: false
      };
    }

    const leave = record.leave || '';
    const leaveDeductionMinutes = LEAVE_MANDATORY_DEDUCTION_MINUTES[leave] || 0;
    const rawBreakSum = sumBreaks(record.breaks);
    const otherSum = sumOthers(record.others);
    const rawDeduction = rawBreakSum;
    const normalizedIn = normalizeClockIn(record.clockIn);
    const clockInMin = parseTimeToMinutes(normalizedIn);
    const clockOutMin = parseTimeToMinutes(record.clockOut);

    if (isSpecialLeave(leave)) {
      return {
        hasRecord: true,
        hasCompletedWork: false,
        inProgress: false,
        isFullLeave: true,
        isSpecialLeave: true,
        isHalfLeave: false,
        isFullDayExternal: false,
        leave,
        leaveDeductionMinutes: 0,
        targetMinutes: 0,
        actualWorkMinutes: 0,
        totalMinutes: 0,
        stayMinutes: 0,
        totalStayMinutes: 0,
        rawBreakSum: 0,
        otherSum: 0,
        otherAddedMinutes: 0,
        otherInsideMinutes: 0,
        rawDeduction: 0,
        minDeductionRule: 0,
        effectiveDeduction: 0,
        deductionAutoAdjusted: false,
        deductionExceeded: false,
        effectiveBreak: 0,
        isUnderHalfTarget: false,
        expectedClockOut: null,
        expectedBreakNote: 0,
        invalidTimeOrder: false,
        negativeClamped: false
      };
    }

    if (isFullDayLeave(leave)) {
      return {
        hasRecord: true,
        hasCompletedWork: false, // 의무 근로 시간에서 8시간 직접 차감 (총 업무 수행 시간에 중복 가산 안 함)
        inProgress: false,
        isFullLeave: true,
        isSpecialLeave: false,
        isHalfLeave: false,
        isFullDayExternal: false,
        leave,
        leaveDeductionMinutes: STANDARD_DAY_MINUTES,
        targetMinutes: 0,
        actualWorkMinutes: 0,
        totalMinutes: 0,
        stayMinutes: 0,
        totalStayMinutes: 0,
        rawBreakSum: 0,
        otherSum: 0,
        otherAddedMinutes: 0,
        otherInsideMinutes: 0,
        rawDeduction: 0,
        minDeductionRule: 0,
        effectiveDeduction: 0,
        deductionAutoAdjusted: false,
        deductionExceeded: false,
        effectiveBreak: 0,
        isUnderHalfTarget: false,
        expectedClockOut: null,
        expectedBreakNote: 0,
        invalidTimeOrder: false,
        negativeClamped: false
      };
    }

    const halfLeave = isHalfDayLeave(leave);
    const targetMinutes = halfLeave ? HALF_DAY_MINUTES : STANDARD_DAY_MINUTES;

    // 출근 & 퇴근 모두 입력됨
    if (clockInMin !== null && clockOutMin !== null) {
      let adjustedOut = clockOutMin;
      let invalidTimeOrder = false;

      if (record.nextDay) {
        adjustedOut += 1440;
      } else if (clockOutMin < clockInMin) {
        invalidTimeOrder = true;
      }

      if (invalidTimeOrder) {
        return {
          hasRecord: true,
          hasCompletedWork: false,
          inProgress: false,
          isFullLeave: false,
          isSpecialLeave: false,
          isHalfLeave: halfLeave,
          isFullDayExternal: false,
          leave,
          leaveDeductionMinutes,
          targetMinutes,
          actualWorkMinutes: 0,
          totalMinutes: 0,
          stayMinutes: 0,
          totalStayMinutes: 0,
          rawBreakSum,
          otherSum,
          otherAddedMinutes: 0,
          otherInsideMinutes: 0,
          rawDeduction,
          minDeductionRule: 0,
          effectiveDeduction: rawDeduction,
          deductionAutoAdjusted: false,
          deductionExceeded: false,
          effectiveBreak: rawBreakSum,
          isUnderHalfTarget: false,
          expectedClockOut: null,
          expectedBreakNote: 0,
          invalidTimeOrder: true,
          negativeClamped: false
        };
      }

      const stayMinutes = adjustedOut - clockInMin;
      const otherSplit = splitOtherMinutesByStay(record.others, clockInMin, adjustedOut, Boolean(record.nextDay));
      const otherAddedMinutes = otherSplit.addedMinutes;
      const otherInsideMinutes = otherSplit.insideMinutes;
      const totalStayMinutes = stayMinutes + otherAddedMinutes;

      // 반차일은 체류 시간 무관하게 입력한 휴식만 차감
      // 일반 근무일은 (체류 + 출근전/퇴근후 외부 업무) 9시간 이상 최소 60분, 9시간 미만 최소 30분 공제
      const minDeductionRule = halfLeave
        ? 0
        : (totalStayMinutes >= STAY_LONG_THRESHOLD_MINUTES ? MIN_BREAK_LONG_MINUTES : MIN_BREAK_SHORT_MINUTES);
      const effectiveDeduction = halfLeave
        ? rawBreakSum
        : Math.max(minDeductionRule, rawBreakSum);
      const deductionAutoAdjusted = !halfLeave && rawBreakSum < minDeductionRule;
      const deductionExceeded = !halfLeave && rawBreakSum > minDeductionRule;
      const effectiveBreak = effectiveDeduction;

      const rawActual = totalStayMinutes - effectiveDeduction;
      const negativeClamped = rawActual < 0;
      const actualWorkMinutes = Math.max(0, rawActual);
      const isUnderHalfTarget = halfLeave && actualWorkMinutes < HALF_DAY_MINUTES;

      return {
        hasRecord: true,
        hasCompletedWork: true,
        inProgress: false,
        isFullLeave: false,
        isSpecialLeave: false,
        isHalfLeave: halfLeave,
        isFullDayExternal: false,
        leave,
        leaveDeductionMinutes,
        targetMinutes,
        actualWorkMinutes,
        totalMinutes: actualWorkMinutes,
        stayMinutes,
        totalStayMinutes,
        rawBreakSum,
        otherSum,
        otherAddedMinutes,
        otherInsideMinutes,
        rawDeduction,
        minDeductionRule,
        effectiveDeduction,
        deductionAutoAdjusted,
        deductionExceeded,
        effectiveBreak,
        isUnderHalfTarget,
        expectedClockOut: null,
        expectedBreakNote: 0,
        invalidTimeOrder: false,
        negativeClamped
      };
    }

    // 출근만 입력됨 -> 근무 중 & 예상 퇴근 시각 계산
    // (출근 전 외부 업무 & 분 직접 입력만 가산, 출근 이후 구간은 진행 중 체류 내 외근으로 이중 반영 방지)
    if (clockInMin !== null) {
      const otherSplit = splitOtherMinutesByStay(record.others, clockInMin, null, Boolean(record.nextDay));
      const otherAddedMinutes = otherSplit.addedMinutes;
      const otherInsideMinutes = otherSplit.insideMinutes;

      let totalStayNeeded = 0;
      let expectedBreakNote = 0;

      if (halfLeave) {
        expectedBreakNote = rawBreakSum;
        totalStayNeeded = HALF_DAY_MINUTES + rawBreakSum;
      } else {
        const candidate30 = STANDARD_DAY_MINUTES + Math.max(MIN_BREAK_SHORT_MINUTES, rawBreakSum);
        if (candidate30 < STAY_LONG_THRESHOLD_MINUTES) {
          totalStayNeeded = candidate30;
          expectedBreakNote = Math.max(MIN_BREAK_SHORT_MINUTES, rawBreakSum);
        } else {
          expectedBreakNote = Math.max(MIN_BREAK_LONG_MINUTES, rawBreakSum);
          totalStayNeeded = STANDARD_DAY_MINUTES + expectedBreakNote;
        }
      }

      const expectedSpan = Math.max(0, totalStayNeeded - otherAddedMinutes);
      const expectedTotal = clockInMin + expectedSpan;
      const isNextDayExpected = expectedTotal >= 1440;
      const expectedClockOut = (isNextDayExpected ? '익일 ' : '') + minutesToHHMM(expectedTotal);

      return {
        hasRecord: true,
        hasCompletedWork: false,
        inProgress: true,
        isFullLeave: false,
        isSpecialLeave: false,
        isHalfLeave: halfLeave,
        isFullDayExternal: false,
        leave,
        leaveDeductionMinutes,
        targetMinutes,
        actualWorkMinutes: 0,
        totalMinutes: 0,
        stayMinutes: 0,
        totalStayMinutes: 0,
        rawBreakSum,
        otherSum,
        otherAddedMinutes,
        otherInsideMinutes,
        rawDeduction,
        minDeductionRule: halfLeave ? 0 : MIN_BREAK_SHORT_MINUTES,
        effectiveDeduction: expectedBreakNote,
        deductionAutoAdjusted: !halfLeave && rawBreakSum < MIN_BREAK_SHORT_MINUTES,
        deductionExceeded: false,
        effectiveBreak: rawBreakSum,
        isUnderHalfTarget: false,
        expectedClockOut,
        expectedBreakNote,
        invalidTimeOrder: false,
        negativeClamped: false
      };
    }

    // 반차만 선택됨 (출·퇴근 미입력, 기타 근무 시간 입력 시 반차 기준 적용: 입력한 휴식만 차감)
    if (halfLeave) {
      const hasOtherWork = otherSum > 0;
      const rawActual = hasOtherWork ? otherSum - rawBreakSum : 0;
      const negativeClamped = hasOtherWork && rawActual < 0;
      const actualWorkMinutes = hasOtherWork ? Math.max(0, rawActual) : 0;
      return {
        hasRecord: true,
        hasCompletedWork: hasOtherWork,
        inProgress: false,
        isFullLeave: false,
        isSpecialLeave: false,
        isHalfLeave: true,
        isFullDayExternal: hasOtherWork,
        leave,
        leaveDeductionMinutes: HALF_DAY_MINUTES,
        targetMinutes: HALF_DAY_MINUTES,
        actualWorkMinutes,
        totalMinutes: actualWorkMinutes,
        stayMinutes: 0,
        totalStayMinutes: hasOtherWork ? otherSum : 0,
        rawBreakSum,
        otherSum,
        otherAddedMinutes: hasOtherWork ? otherSum : 0,
        otherInsideMinutes: 0,
        rawDeduction,
        minDeductionRule: 0,
        effectiveDeduction: rawBreakSum,
        deductionAutoAdjusted: false,
        deductionExceeded: false,
        effectiveBreak: rawBreakSum,
        isUnderHalfTarget: hasOtherWork && actualWorkMinutes < HALF_DAY_MINUTES,
        expectedClockOut: null,
        expectedBreakNote: 0,
        invalidTimeOrder: false,
        negativeClamped
      };
    }

    // 종일 외근·출장 (출·퇴근 미입력 & 기타 입력): 무조건 9시간 이상 체류 로직 적용 (최소 휴식 60분 공제)
    if (otherSum > 0) {
      const minDeductionRule = MIN_BREAK_LONG_MINUTES;
      const effectiveDeduction = Math.max(minDeductionRule, rawBreakSum);
      const deductionAutoAdjusted = rawBreakSum < minDeductionRule;
      const deductionExceeded = rawBreakSum > minDeductionRule;
      const rawActual = otherSum - effectiveDeduction;
      const negativeClamped = rawActual < 0;
      const actualWorkMinutes = Math.max(0, rawActual);

      return {
        hasRecord: true,
        hasCompletedWork: true,
        inProgress: false,
        isFullLeave: false,
        isSpecialLeave: false,
        isHalfLeave: false,
        isFullDayExternal: true,
        leave: '',
        leaveDeductionMinutes: 0,
        targetMinutes: STANDARD_DAY_MINUTES,
        actualWorkMinutes,
        totalMinutes: actualWorkMinutes,
        stayMinutes: 0,
        totalStayMinutes: otherSum,
        rawBreakSum,
        otherSum,
        otherAddedMinutes: otherSum,
        otherInsideMinutes: 0,
        rawDeduction,
        minDeductionRule,
        effectiveDeduction,
        deductionAutoAdjusted,
        deductionExceeded,
        effectiveBreak: effectiveDeduction,
        isUnderHalfTarget: false,
        expectedClockOut: null,
        expectedBreakNote: 0,
        invalidTimeOrder: false,
        negativeClamped
      };
    }

    // 출·퇴근 및 완료된 기타 없이 휴식 또는 진행 중 시작시각만 입력된 경우
    if (rawBreakSum > 0 || record.pendingBreakStart || record.pendingOtherStart) {
      return {
        hasRecord: true,
        hasCompletedWork: false,
        inProgress: false,
        isFullLeave: false,
        isSpecialLeave: false,
        isHalfLeave: false,
        isFullDayExternal: false,
        leave: '',
        leaveDeductionMinutes: 0,
        targetMinutes: STANDARD_DAY_MINUTES,
        actualWorkMinutes: 0,
        totalMinutes: 0,
        stayMinutes: 0,
        totalStayMinutes: 0,
        rawBreakSum,
        otherSum: 0,
        otherAddedMinutes: 0,
        otherInsideMinutes: 0,
        rawDeduction,
        minDeductionRule: 0,
        effectiveDeduction: rawBreakSum,
        deductionAutoAdjusted: false,
        deductionExceeded: false,
        effectiveBreak: rawBreakSum,
        isUnderHalfTarget: false,
        expectedClockOut: null,
        expectedBreakNote: 0,
        invalidTimeOrder: false,
        negativeClamped: false
      };
    }

    return {
      hasRecord: false,
      hasCompletedWork: false,
      inProgress: false,
      isFullLeave: false,
      isSpecialLeave: false,
      isHalfLeave: false,
      isFullDayExternal: false,
      leave: '',
      leaveDeductionMinutes: 0,
      targetMinutes: STANDARD_DAY_MINUTES,
      actualWorkMinutes: 0,
      totalMinutes: 0,
      stayMinutes: 0,
      totalStayMinutes: 0,
      rawBreakSum: 0,
      otherSum: 0,
      otherAddedMinutes: 0,
      otherInsideMinutes: 0,
      rawDeduction: 0,
      minDeductionRule: 0,
      effectiveDeduction: 0,
      deductionAutoAdjusted: false,
      deductionExceeded: false,
      effectiveBreak: 0,
      isUnderHalfTarget: false,
      expectedClockOut: null,
      expectedBreakNote: 0,
      invalidTimeOrder: false,
      negativeClamped: false
    };
  }

  // ---------- Past Record Migration (08:00 이전 출근 -> 08:00 일괄 보정) ----------

  function migrateRecordsClockIn(recordsObj) {
    if (!recordsObj || typeof recordsObj !== 'object') return false;
    let migrated = false;
    Object.keys(recordsObj).forEach((dateKey) => {
      const rec = recordsObj[dateKey];
      if (!rec || typeof rec !== 'object') return;
      if (rec.clockIn && isBeforeEightAM(rec.clockIn)) {
        rec.clockIn = '08:00';
        migrated = true;
      }
    });
    return migrated;
  }

  // ---------- Application State ----------

  let today = getTodayDate();
  let viewYear = today.year;
  let viewMonthIndex = today.monthIndex;
  let selectedDateKey = null;
  let activeColumn = null; // null | 'work' | 'leave'

  let draftDateKey = null;
  let draftBreaks = []; // numbers (v2.00 legacy) or { start, end, minutes }
  let draftOthers = [];
  let lastBreakFocusToastAt = 0;

  let deferredInstallPrompt = null;

  function loadState() {
    let migrated = false;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        const records = parsed.records && typeof parsed.records === 'object' ? parsed.records : {};
        migrated = migrateRecordsClockIn(records);
        return {
          state: {
            workerName: typeof parsed.workerName === 'string' ? parsed.workerName : '',
            theme: parsed.theme && THEME_META[parsed.theme] ? parsed.theme : 'navy',
            leaveCycleMode: parsed.leaveCycleMode === 'jan-dec' ? 'jan-dec' : 'mar-feb',
            updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : null,
            lastCloudSyncAt: typeof parsed.lastCloudSyncAt === 'string' ? parsed.lastCloudSyncAt : null,
            pendingCloudUpload: Boolean(parsed.pendingCloudUpload),
            lastBackupAt: typeof parsed.lastBackupAt === 'string' ? parsed.lastBackupAt : null,
            backupSnoozeUntil: typeof parsed.backupSnoozeUntil === 'string' ? parsed.backupSnoozeUntil : null,
            dirtySinceBackup: Number.isFinite(parsed.dirtySinceBackup) ? parsed.dirtySinceBackup : 0,
            mandatoryHoursByMonth:
              parsed.mandatoryHoursByMonth && typeof parsed.mandatoryHoursByMonth === 'object'
                ? parsed.mandatoryHoursByMonth
                : {},
            mandatoryManualByMonth:
              parsed.mandatoryManualByMonth && typeof parsed.mandatoryManualByMonth === 'object'
                ? parsed.mandatoryManualByMonth
                : {},
            totalAnnualLeaveByYear:
              parsed.totalAnnualLeaveByYear && typeof parsed.totalAnnualLeaveByYear === 'object'
                ? parsed.totalAnnualLeaveByYear
                : {},
            usedLeaveOffsetByCycle:
              parsed.usedLeaveOffsetByCycle && typeof parsed.usedLeaveOffsetByCycle === 'object'
                ? parsed.usedLeaveOffsetByCycle
                : {},
            records
          },
          migrated
        };
      }
    } catch (err) {
      console.error('Failed to load state:', err);
    }
    return {
      state: {
        workerName: '',
        theme: 'navy',
        leaveCycleMode: 'mar-feb',
        updatedAt: null,
        lastCloudSyncAt: null,
        pendingCloudUpload: false,
        lastBackupAt: null,
        backupSnoozeUntil: null,
        dirtySinceBackup: 0,
        mandatoryHoursByMonth: {},
        mandatoryManualByMonth: {},
        totalAnnualLeaveByYear: {},
        usedLeaveOffsetByCycle: {},
        records: {}
      },
      migrated: false
    };
  }

  const initialLoad = loadState();
  let state = initialLoad.state;
  let cloudSyncTimer = null;
  let cloudState = {
    configured: false,
    ready: false,
    user: null,
    syncing: false,
    lastError: null,
    pendingConflictCloudData: null
  };

  function saveState(options = {}) {
    const { skipCloud = false, touchUpdatedAt = true } = options;
    if (touchUpdatedAt) {
      state.updatedAt = new Date().toISOString();
      if (cloudState.user) {
        state.pendingCloudUpload = true;
      }
    }
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (err) {
      console.error('Failed to save state:', err);
      showToast('저장 공간이 부족해 데이터를 저장하지 못했습니다.', 'warn');
    }
    if (!skipCloud && cloudState.user && window.LetsGoHomeCloud && window.LetsGoHomeCloud.isReady()) {
      scheduleCloudUpload();
    }
  }

  // 매월 1일 (및 해당 월 최초 진입 시) 의무 근로 시간 자동 세팅
  function ensureMonthAutoMandatorySeeded(year, monthIndex, persist = true) {
    const mk = toMonthKey(year, monthIndex);
    if (state.mandatoryManualByMonth && state.mandatoryManualByMonth[mk]) {
      return state.mandatoryHoursByMonth[mk];
    }
    const auto = computeAutoMandatoryHours(year, monthIndex);
    if (state.mandatoryHoursByMonth[mk] !== auto.recommendedHours) {
      state.mandatoryHoursByMonth[mk] = auto.recommendedHours;
      if (persist) {
        saveState({ skipCloud: true, touchUpdatedAt: false });
      }
    }
    return auto.recommendedHours;
  }

  function getBaseMandatoryHours(year, monthIndex) {
    const mk = toMonthKey(year, monthIndex);
    if (state.mandatoryManualByMonth && state.mandatoryManualByMonth[mk]) {
      const val = state.mandatoryHoursByMonth[mk];
      if (typeof val === 'number' && val > 0) return val;
    }
    return computeAutoMandatoryHours(year, monthIndex).recommendedHours;
  }

  function getMonthLeaveDeductionMinutes(year, monthIndex) {
    const prefix = `${year}-${pad2(monthIndex + 1)}-`;
    let total = 0;
    Object.keys(state.records).forEach((dateKey) => {
      if (!dateKey.startsWith(prefix)) return;
      const rec = state.records[dateKey];
      if (!rec || !rec.leave) return;
      total += LEAVE_MANDATORY_DEDUCTION_MINUTES[rec.leave] || 0;
    });
    return total;
  }

  function getLeaveDeductionCategory(leave) {
    if (!leave) return '';
    if (leave === '오전 반차' || leave === '오후 반차' || leave === '반차') return '반차';
    if (leave === '연차') return '연차';
    if (leave === '공가') return '공가';
    return leave;
  }

  function getMonthLeaveDeductionBreakdown(year, monthIndex) {
    const prefix = `${year}-${pad2(monthIndex + 1)}-`;
    const byCategory = new Map();
    Object.keys(state.records).forEach((dateKey) => {
      if (!dateKey.startsWith(prefix)) return;
      const rec = state.records[dateKey];
      if (!rec || !rec.leave) return;
      const mins = LEAVE_MANDATORY_DEDUCTION_MINUTES[rec.leave] || 0;
      if (mins <= 0) return;
      const category = getLeaveDeductionCategory(rec.leave);
      byCategory.set(category, (byCategory.get(category) || 0) + mins);
    });

    const preferredOrder = ['연차', '반차', '공가', '휴가'];
    const orderedKeys = [
      ...preferredOrder.filter((k) => byCategory.has(k)),
      ...[...byCategory.keys()].filter((k) => !preferredOrder.includes(k))
    ];

    return orderedKeys.map((label) => {
      const minutes = byCategory.get(label);
      return {
        label,
        minutes,
        hours: Math.round((minutes / 60) * 10) / 10
      };
    });
  }

  function formatLeaveDeductionSummary(breakdown) {
    if (!Array.isArray(breakdown) || breakdown.length === 0) return '';
    return breakdown.map((item) => `${item.label} ${item.hours}h`).join(' · ');
  }

  function getEffectiveMandatoryInfo(year, monthIndex) {
    const mk = toMonthKey(year, monthIndex);
    const auto = computeAutoMandatoryHours(year, monthIndex);
    const isManual = Boolean(state.mandatoryManualByMonth && state.mandatoryManualByMonth[mk]);
    const baseHours = getBaseMandatoryHours(year, monthIndex);
    const leaveDeductionMinutes = getMonthLeaveDeductionMinutes(year, monthIndex);
    const leaveDeductionBreakdown = getMonthLeaveDeductionBreakdown(year, monthIndex);
    const effectiveMinutes = Math.max(0, baseHours * 60 - leaveDeductionMinutes);
    const effectiveHours = Math.round((effectiveMinutes / 60) * 10) / 10;

    return {
      mk,
      auto,
      isManual,
      baseHours,
      leaveDeductionMinutes,
      leaveDeductionHours: Math.round((leaveDeductionMinutes / 60) * 10) / 10,
      leaveDeductionBreakdown,
      leaveDeductionSummary: formatLeaveDeductionSummary(leaveDeductionBreakdown),
      effectiveMinutes,
      effectiveHours
    };
  }

  function getLeaveCycleStartYear(year, monthIndex) {
    if (state.leaveCycleMode === 'jan-dec') {
      return year;
    }
    return monthIndex >= 2 ? year : year - 1;
  }

  function getLeaveCycleKey(mode, startYear) {
    return `${mode}_${startYear}`;
  }

  function getTotalAnnualLeave(cycleStartYear) {
    const yk = String(cycleStartYear);
    const val = state.totalAnnualLeaveByYear[yk];
    return typeof val === 'number' && val >= 0 ? val : DEFAULT_ANNUAL_LEAVE;
  }

  function getUsedLeaveOffset(mode, startYear) {
    const key = getLeaveCycleKey(mode, startYear);
    const val = state.usedLeaveOffsetByCycle ? state.usedLeaveOffsetByCycle[key] : 0;
    return Number.isFinite(val) ? val : 0;
  }

  function computeAnnualLeaveStats(year, monthIndex) {
    const mode = state.leaveCycleMode === 'jan-dec' ? 'jan-dec' : 'mar-feb';
    const startYear = getLeaveCycleStartYear(year, monthIndex);
    const endYear = mode === 'jan-dec' ? startYear : startYear + 1;
    const startKey = mode === 'jan-dec' ? `${startYear}-01-01` : `${startYear}-03-01`;
    const endKey = mode === 'jan-dec' ? `${startYear}-12-31` : `${endYear}-02-29`;
    const periodLabel = mode === 'jan-dec'
      ? `${startYear}.01~${startYear}.12`
      : `${startYear}.03~${endYear}.02`;
    let calendarUsedDays = 0;

    Object.keys(state.records).forEach((dateKey) => {
      if (dateKey < startKey || dateKey > endKey) return;
      const rec = state.records[dateKey];
      if (!rec || !rec.leave) return;
      calendarUsedDays += LEAVE_DEDUCTION_DAYS[rec.leave] || 0;
    });

    const roundedCalendarUsed = Math.round(calendarUsedDays * 10) / 10;
    const manualOffset = Math.round(getUsedLeaveOffset(mode, startYear) * 10) / 10;
    const totalDays = getTotalAnnualLeave(startYear);
    const usedDays = Math.max(0, Math.round((roundedCalendarUsed + manualOffset) * 10) / 10);
    const remainingDays = Math.round((totalDays - usedDays) * 10) / 10;

    return {
      mode,
      startYear,
      endYear,
      cycleKey: getLeaveCycleKey(mode, startYear),
      periodLabel,
      totalDays,
      calendarUsedDays: roundedCalendarUsed,
      manualOffset,
      usedDays,
      remainingDays
    };
  }

  function computeMonthStats(year, monthIndex) {
    const prefix = `${year}-${pad2(monthIndex + 1)}-`;
    let totalMinutes = 0;
    let workDayCount = 0;
    let weightedWorkDays = 0;
    let overUnderMinutes = 0;

    Object.keys(state.records).forEach((dateKey) => {
      if (!dateKey.startsWith(prefix)) return;
      const calc = computeDayWork(state.records[dateKey]);
      if (calc.hasCompletedWork) {
        totalMinutes += calc.totalMinutes;
        workDayCount += 1;
        weightedWorkDays += calc.isHalfLeave ? 0.5 : 1;
        overUnderMinutes += calc.totalMinutes - calc.targetMinutes;
      }
    });

    const mandatoryInfo = getEffectiveMandatoryInfo(year, monthIndex);
    const avgMinutes = weightedWorkDays > 0 ? Math.round(totalMinutes / weightedWorkDays) : 0;
    const remainingMinutes = mandatoryInfo.effectiveMinutes - totalMinutes;

    return {
      mandatoryInfo,
      mandatoryHours: mandatoryInfo.effectiveHours,
      mandatoryMinutes: mandatoryInfo.effectiveMinutes,
      totalMinutes,
      workDays: workDayCount,
      weightedWorkDays,
      avgMinutes,
      remainingMinutes,
      overUnderMinutes
    };
  }

  // ---------- DOM Elements ----------

  const el = {
    workerNameInput: document.getElementById('workerNameInput'),
    mandatoryHoursInput: document.getElementById('mandatoryHoursInput'),
    mandatorySubMeta: document.getElementById('mandatorySubMeta'),
    btnResetAutoMandatory: document.getElementById('btnResetAutoMandatory'),
    btnPrevMonth: document.getElementById('btnPrevMonth'),
    btnNextMonth: document.getElementById('btnNextMonth'),
    btnCurrentMonthLabel: document.getElementById('btnCurrentMonthLabel'),
    btnGoToday: document.getElementById('btnGoToday'),
    calendarGrid: document.getElementById('calendarGrid'),

    dateActionPanel: document.getElementById('dateActionPanel'),
    selectedDateLabel: document.getElementById('selectedDateLabel'),
    selectedDateBadge: document.getElementById('selectedDateBadge'),
    btnCloseDatePanel: document.getElementById('btnCloseDatePanel'),
    btnColWork: document.getElementById('btnColWork'),
    btnColLeave: document.getElementById('btnColLeave'),
    workColSub: document.getElementById('workColSub'),
    leaveColSub: document.getElementById('leaveColSub'),

    workInputArea: document.getElementById('workInputArea'),
    workFullLeaveNotice: document.getElementById('workFullLeaveNotice'),
    workHalfLeaveNotice: document.getElementById('workHalfLeaveNotice'),
    halfLeaveNoticeText: document.getElementById('halfLeaveNoticeText'),
    workFormFields: document.getElementById('workFormFields'),
    inputClockIn: document.getElementById('inputClockIn'),
    inputClockOut: document.getElementById('inputClockOut'),
    inputNextDay: document.getElementById('inputNextDay'),
    inputBreakStart: document.getElementById('inputBreakStart'),
    inputBreakEnd: document.getElementById('inputBreakEnd'),
    btnAddBreak: document.getElementById('btnAddBreak'),
    breakRuleHint: document.getElementById('breakRuleHint'),
    breakSumLive: document.getElementById('breakSumLive'),
    breakEntryList: document.getElementById('breakEntryList'),
    inputOtherStart: document.getElementById('inputOtherStart'),
    inputOtherEnd: document.getElementById('inputOtherEnd'),
    btnAddOtherInterval: document.getElementById('btnAddOtherInterval'),
    inputOtherMinutes: document.getElementById('inputOtherMinutes'),
    btnAddOther: document.getElementById('btnAddOther'),
    otherSumLive: document.getElementById('otherSumLive'),
    otherEntryList: document.getElementById('otherEntryList'),
    workPreviewBox: document.getElementById('workPreviewBox'),
    workPreviewText: document.getElementById('workPreviewText'),
    btnClearDay: document.getElementById('btnClearDay'),
    btnSaveWork: document.getElementById('btnSaveWork'),

    leaveInputArea: document.getElementById('leaveInputArea'),
    selectLeaveType: document.getElementById('selectLeaveType'),
    leaveHelpText: document.getElementById('leaveHelpText'),

    infoMonthScope: document.getElementById('infoMonthScope'),
    btnJumpToTodayInfo: document.getElementById('btnJumpToTodayInfo'),
    statTotalWork: document.getElementById('statTotalWork'),
    statWorkDaysSub: document.getElementById('statWorkDaysSub'),
    statAvgWork: document.getElementById('statAvgWork'),
    statRemainingWork: document.getElementById('statRemainingWork'),
    statRemainingSub: document.getElementById('statRemainingSub'),
    statDeltaCard: document.getElementById('statDeltaCard'),
    statOverUnder: document.getElementById('statOverUnder'),
    statOverUnderSub: document.getElementById('statOverUnderSub'),

    annualLeaveYearBadge: document.getElementById('annualLeaveYearBadge'),
    totalAnnualLeaveInput: document.getElementById('totalAnnualLeaveInput'),
    usedAnnualLeaveInput: document.getElementById('usedAnnualLeaveInput'),
    statRemainingLeave: document.getElementById('statRemainingLeave'),
    statRemainingLeaveBox: document.getElementById('statRemainingLeaveBox'),
    usedLeaveOffsetRow: document.getElementById('usedLeaveOffsetRow'),
    usedLeaveOffsetText: document.getElementById('usedLeaveOffsetText'),
    btnResetUsedLeaveOffset: document.getElementById('btnResetUsedLeaveOffset'),

    dailyDateNum: document.getElementById('dailyDateNum'),
    dailyDayWeek: document.getElementById('dailyDayWeek'),
    todayHighlightCard: document.querySelector('.today-highlight-card'),
    infoSection: document.querySelector('.info-section'),
    dailyWorkTitle: document.getElementById('dailyWorkTitle'),
    dailyLeaveTag: document.getElementById('dailyLeaveTag'),
    statTodayWork: document.getElementById('statTodayWork'),
    statExpectedOut: document.getElementById('statExpectedOut'),
    infoClockIn: document.getElementById('infoClockIn'),
    infoBreak: document.getElementById('infoBreak'),
    infoBreakSub: document.getElementById('infoBreakSub'),
    infoClockOut: document.getElementById('infoClockOut'),
    infoOther: document.getElementById('infoOther'),
    infoOtherSub: document.getElementById('infoOtherSub'),

    toastContainer: document.getElementById('toastContainer'),

    // v2.50 Central Time Picker Modal
    timePickerModal: document.getElementById('timePickerModal'),
    timePickerTitle: document.getElementById('timePickerTitle'),
    btnCloseTimeModal: document.getElementById('btnCloseTimeModal'),
    tpPreviewPeriod: document.getElementById('tpPreviewPeriod'),
    tpPreviewClock: document.getElementById('tpPreviewClock'),
    tpPreview24: document.getElementById('tpPreview24'),
    tpEarlyClockInHint: document.getElementById('tpEarlyClockInHint'),
    btnTpAm: document.getElementById('btnTpAm'),
    btnTpPm: document.getElementById('btnTpPm'),
    tpHourInput: document.getElementById('tpHourInput'),
    tpMinuteInput: document.getElementById('tpMinuteInput'),
    btnTpNow: document.getElementById('btnTpNow'),
    btnTpClear: document.getElementById('btnTpClear'),
    btnTpCancel: document.getElementById('btnTpCancel'),
    btnTpSave: document.getElementById('btnTpSave'),

    // v2.50 Half-Day Under-4h Alert Modal
    workAlertModal: document.getElementById('workAlertModal'),
    workAlertMain: document.getElementById('workAlertMain'),
    workAlertSub: document.getElementById('workAlertSub'),
    workAlertDetail: document.getElementById('workAlertDetail'),

    btnInstallApp: document.getElementById('btnInstallApp'),
    installModal: document.getElementById('installModal'),
    nativeInstallArea: document.getElementById('nativeInstallArea'),
    btnTriggerNativeInstall: document.getElementById('btnTriggerNativeInstall'),

    btnOpenSettings: document.getElementById('btnOpenSettings'),
    btnOpenTheme: document.getElementById('btnOpenTheme'),
    btnRefreshApp: document.getElementById('btnRefreshApp'),
    btnOpenHelp: document.getElementById('btnOpenHelp'),
    helpModal: document.getElementById('helpModal'),
    helpModalBody: document.getElementById('helpModalBody'),
    btnScrollTop: document.getElementById('btnScrollTop'),
    btnExitApp: document.getElementById('btnExitApp'),
    exitModal: document.getElementById('exitModal'),
    btnConfirmExit: document.getElementById('btnConfirmExit'),
    exitedScreen: document.getElementById('exitedScreen'),
    btnReopenApp: document.getElementById('btnReopenApp'),
    themeModal: document.getElementById('themeModal'),
    settingsModal: document.getElementById('settingsModal'),
    storagePersistStatus: document.getElementById('storagePersistStatus'),
    lastBackupStatus: document.getElementById('lastBackupStatus'),
    backupReminderBanner: document.getElementById('backupReminderBanner'),
    backupReminderTitle: document.getElementById('backupReminderTitle'),
    backupReminderSub: document.getElementById('backupReminderSub'),
    btnQuickBackup: document.getElementById('btnQuickBackup'),
    btnSnoozeBackup: document.getElementById('btnSnoozeBackup'),
    resetConfirmModal: document.getElementById('resetConfirmModal'),
    resetConfirmDesc: document.getElementById('resetConfirmDesc'),
    btnBackupAndReset: document.getElementById('btnBackupAndReset'),
    btnResetWithoutBackup: document.getElementById('btnResetWithoutBackup'),
    btnExportCsv: document.getElementById('btnExportCsv'),
    btnExportJson: document.getElementById('btnExportJson'),
    btnOpenCloudFromSettings: document.getElementById('btnOpenCloudFromSettings'),
    inputImportJson: document.getElementById('inputImportJson'),
    btnResetMonthData: document.getElementById('btnResetMonthData'),

    // Cloud Elements
    btnOpenCloud: document.getElementById('btnOpenCloud'),
    cloudStatusText: document.getElementById('cloudStatusText'),
    cloudModal: document.getElementById('cloudModal'),
    cloudUnconfiguredView: document.getElementById('cloudUnconfiguredView'),
    cloudSignedOutView: document.getElementById('cloudSignedOutView'),
    cloudSignedInView: document.getElementById('cloudSignedInView'),
    inputManualFirebaseConfig: document.getElementById('inputManualFirebaseConfig'),
    btnSaveManualConfig: document.getElementById('btnSaveManualConfig'),
    btnResetManualConfigOut: document.getElementById('btnResetManualConfigOut'),
    btnGoogleSignIn: document.getElementById('btnGoogleSignIn'),
    btnGoogleSignOut: document.getElementById('btnGoogleSignOut'),
    btnSyncNow: document.getElementById('btnSyncNow'),
    btnPullCloud: document.getElementById('btnPullCloud'),
    cloudUserAvatar: document.getElementById('cloudUserAvatar'),
    cloudUserAvatarFallback: document.getElementById('cloudUserAvatarFallback'),
    cloudUserName: document.getElementById('cloudUserName'),
    cloudUserEmail: document.getElementById('cloudUserEmail'),
    cloudBadgeLive: document.getElementById('cloudBadgeLive'),
    cloudSyncDetailStatus: document.getElementById('cloudSyncDetailStatus'),
    cloudLastSyncTime: document.getElementById('cloudLastSyncTime'),

    syncConflictModal: document.getElementById('syncConflictModal'),
    conflictLocalSummary: document.getElementById('conflictLocalSummary'),
    conflictCloudSummary: document.getElementById('conflictCloudSummary'),
    btnMergeSync: document.getElementById('btnMergeSync'),
    btnUseCloudSync: document.getElementById('btnUseCloudSync'),
    btnUseLocalSync: document.getElementById('btnUseLocalSync')
  };

  // ---------- Time Trigger Helpers ----------

  function getTimeFieldValue(triggerEl) {
    return (triggerEl && triggerEl.dataset.value) || '';
  }

  function setTimeFieldValue(triggerEl, hhmm) {
    if (!triggerEl) return;
    const clean = parseTimeToMinutes(hhmm) !== null ? hhmm : '';
    triggerEl.dataset.value = clean;
    triggerEl.classList.toggle('is-empty', !clean);
    const span = triggerEl.querySelector('.time-trigger-text');
    if (span) {
      span.textContent = clean ? formatTimeWithAmPm(clean) : '--:--';
    }
  }

  // ---------- Central Custom Time Picker Modal Controller ----------

  const timePickerState = {
    targetEl: null,
    fieldType: '',
    period: 'AM', // 'AM' | 'PM'
    hour12: 8,    // 1..12
    minute: 0     // 0..59
  };

  function getTimePickerHHMM() {
    let h24 = timePickerState.hour12 % 12;
    if (timePickerState.period === 'PM') h24 += 12;
    return `${pad2(h24)}:${pad2(timePickerState.minute)}`;
  }

  function setTimePickerFromHHMM(hhmm) {
    const min = parseTimeToMinutes(hhmm);
    if (min === null) {
      const now = new Date();
      const h24 = now.getHours();
      timePickerState.period = h24 < 12 ? 'AM' : 'PM';
      timePickerState.hour12 = h24 % 12 === 0 ? 12 : h24 % 12;
      timePickerState.minute = now.getMinutes();
      return;
    }
    const h24 = Math.floor(min / 60);
    timePickerState.period = h24 < 12 ? 'AM' : 'PM';
    timePickerState.hour12 = h24 % 12 === 0 ? 12 : h24 % 12;
    timePickerState.minute = min % 60;
  }

  function renderTimePickerModal() {
    const isAm = timePickerState.period === 'AM';
    const hhmm = getTimePickerHHMM();

    el.btnTpAm.classList.toggle('active', isAm);
    el.btnTpAm.setAttribute('aria-pressed', String(isAm));
    el.btnTpPm.classList.toggle('active', !isAm);
    el.btnTpPm.setAttribute('aria-pressed', String(!isAm));

    if (document.activeElement !== el.tpHourInput) {
      el.tpHourInput.value = pad2(timePickerState.hour12);
    }
    if (document.activeElement !== el.tpMinuteInput) {
      el.tpMinuteInput.value = pad2(timePickerState.minute);
    }

    el.tpPreviewPeriod.textContent = isAm ? '오전' : '오후';
    el.tpPreviewClock.textContent = `${pad2(timePickerState.hour12)}:${pad2(timePickerState.minute)}`;
    el.tpPreview24.textContent = `24H ${hhmm}`;

    const showEarlyHint = timePickerState.fieldType === 'clockIn' && isBeforeEightAM(hhmm);
    el.tpEarlyClockInHint.classList.toggle('hidden', !showEarlyHint);
  }

  function openTimePickerModal(triggerEl) {
    if (!triggerEl) return;
    timePickerState.targetEl = triggerEl;
    timePickerState.fieldType = triggerEl.dataset.timeField || '';
    el.timePickerTitle.textContent = `${triggerEl.dataset.label || '시간'} 입력`;

    const existing = getTimeFieldValue(triggerEl);
    if (existing) {
      setTimePickerFromHHMM(existing);
    } else if (timePickerState.fieldType === 'clockIn') {
      setTimePickerFromHHMM('08:00');
    } else if (timePickerState.fieldType === 'clockOut') {
      setTimePickerFromHHMM('17:00');
    } else if (timePickerState.fieldType === 'breakStart') {
      setTimePickerFromHHMM('12:00');
    } else if (timePickerState.fieldType === 'breakEnd') {
      const startVal = getTimeFieldValue(el.inputBreakStart);
      const startMin = parseTimeToMinutes(startVal);
      if (startMin !== null) {
        setTimePickerFromHHMM(minutesToHHMM(startMin + 30));
      } else {
        setTimePickerFromHHMM('12:30');
      }
    } else if (timePickerState.fieldType === 'otherEnd') {
      const startVal = getTimeFieldValue(el.inputOtherStart);
      const startMin = parseTimeToMinutes(startVal);
      if (startMin !== null) {
        setTimePickerFromHHMM(minutesToHHMM(startMin + 10));
      } else {
        setTimePickerFromHHMM('');
      }
    } else {
      setTimePickerFromHHMM('');
    }

    // Clear active focus before setting input values
    el.tpHourInput.value = pad2(timePickerState.hour12);
    el.tpMinuteInput.value = pad2(timePickerState.minute);
    renderTimePickerModal();
    openModal('timePickerModal');
  }

  function commitTimePickerTypedInputs() {
    const rawH = el.tpHourInput.value.trim();
    if (rawH !== '') {
      let h = Math.floor(Number(rawH));
      if (Number.isFinite(h)) {
        if (h === 0) {
          timePickerState.period = 'AM';
          timePickerState.hour12 = 12;
        } else if (h >= 13 && h <= 23) {
          timePickerState.period = 'PM';
          timePickerState.hour12 = h - 12;
        } else if (h >= 1 && h <= 12) {
          timePickerState.hour12 = h;
        } else {
          timePickerState.hour12 = 12;
        }
      }
    }

    const rawM = el.tpMinuteInput.value.trim();
    if (rawM !== '') {
      let m = Math.floor(Number(rawM));
      if (Number.isFinite(m)) {
        timePickerState.minute = Math.max(0, Math.min(59, m));
      }
    }
  }

  function showHalfLeaveUnder4hAlert(actualMinutes) {
    el.workAlertMain.textContent = '근로 시간이 4시간 미만입니다.';
    el.workAlertSub.textContent = '반차일은 출근 후 최소 4시간 근로가 필요합니다.';
    if (el.workAlertDetail) {
      el.workAlertDetail.textContent = `현재 근로 시간: ${formatHoursMinutes(actualMinutes)}`;
    }
    openModal('workAlertModal');
  }

  function checkHalfLeaveUnder4hOnClockOut() {
    if (!selectedDateKey) return;
    const rec = state.records[selectedDateKey] || {};
    if (!isHalfDayLeave(rec.leave || '')) return;

    const previewRec = buildDraftPreviewRecord();
    if (!previewRec.clockIn || !previewRec.clockOut) return;
    const calc = computeDayWork(previewRec);
    if (!calc.invalidTimeOrder && calc.isUnderHalfTarget) {
      showHalfLeaveUnder4hAlert(calc.actualWorkMinutes);
    }
  }

  function applyTimeValueToField(triggerEl, rawHHMM, options = {}) {
    if (!triggerEl) return;
    const fieldType = triggerEl.dataset.timeField || '';
    let valueToSet = rawHHMM;

    if (fieldType === 'clockIn' && valueToSet && isBeforeEightAM(valueToSet)) {
      valueToSet = '08:00';
      showToast('오전 8시 이전 출근은 08:00으로 자동 세팅됩니다.', 'info', 2200);
    }

    setTimeFieldValue(triggerEl, valueToSet);
    renderWorkPreview();
    autoSaveWorkDraft();

    if (fieldType === 'clockOut' && valueToSet && !options.skipHalfAlert) {
      checkHalfLeaveUnder4hOnClockOut();
    }
  }

  // ---------- Theme Mode ----------

  function applyTheme(themeId, persist = true) {
    const validId = THEME_META[themeId] ? themeId : 'navy';
    const mode = THEME_META[validId].mode;
    const schemeValue = mode === 'light' ? 'only light' : 'dark';

    document.documentElement.dataset.theme = validId;
    document.documentElement.dataset.colorMode = mode;
    document.documentElement.style.colorScheme = schemeValue;

    const metaColorScheme = document.querySelector('meta[name="color-scheme"]');
    if (metaColorScheme) metaColorScheme.setAttribute('content', schemeValue);
    const metaSupportedScheme = document.querySelector('meta[name="supported-color-schemes"]');
    if (metaSupportedScheme) metaSupportedScheme.setAttribute('content', schemeValue);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute('content', THEME_META[validId].themeColor);

    document.querySelectorAll('.theme-option-btn').forEach((btn) => {
      const isActive = btn.dataset.themeId === validId;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-pressed', String(isActive));
    });

    if (persist) {
      state.theme = validId;
      saveState();
    }
  }

  // ---------- Storage Persist & Smart Backup Reminder ----------

  let isStoragePersisted = null;

  async function requestPersistentStorage() {
    try {
      if (navigator.storage && navigator.storage.persisted) {
        let persisted = await navigator.storage.persisted();
        if (!persisted && navigator.storage.persist) {
          persisted = await navigator.storage.persist();
        }
        isStoragePersisted = Boolean(persisted);
      } else {
        isStoragePersisted = false;
      }
    } catch (err) {
      isStoragePersisted = false;
    }
    renderBackupStatusUI();
  }

  function formatBackupTimestamp(isoString) {
    if (!isoString) return '백업 이력 없음';
    const d = new Date(isoString);
    if (Number.isNaN(d.getTime())) return '백업 이력 없음';
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  }

  function renderBackupStatusUI() {
    if (el.storagePersistStatus) {
      if (isStoragePersisted === true) {
        el.storagePersistStatus.textContent = '🛡️ 영구 보호 활성';
      } else if (isStoragePersisted === false) {
        el.storagePersistStatus.textContent = '💾 기기 저장소 (정기 백업 권장)';
      } else {
        el.storagePersistStatus.textContent = '확인 중...';
      }
    }
    if (el.lastBackupStatus) {
      el.lastBackupStatus.textContent = formatBackupTimestamp(state.lastBackupAt);
    }
    renderBackupReminderBanner();
  }

  function renderBackupReminderBanner() {
    if (!el.backupReminderBanner) return;

    if (cloudState.user && cloudState.ready) {
      el.backupReminderBanner.classList.add('hidden');
      return;
    }

    const recordCount = Object.keys(state.records).length;
    if (recordCount === 0) {
      el.backupReminderBanner.classList.add('hidden');
      return;
    }

    if (state.backupSnoozeUntil) {
      const snoozeTime = new Date(state.backupSnoozeUntil).getTime();
      if (!Number.isNaN(snoozeTime) && Date.now() < snoozeTime) {
        el.backupReminderBanner.classList.add('hidden');
        return;
      }
    }

    const now = new Date();
    const daysInCurrentMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    const isMonthEnd = now.getDate() >= daysInCurrentMonth - 2;
    const daysSinceBackup = state.lastBackupAt
      ? Math.floor((Date.now() - new Date(state.lastBackupAt).getTime()) / (1000 * 60 * 60 * 24))
      : null;

    let shouldShow = false;
    let title = '🛡️ 데이터 백업을 권장해요';
    let sub = '브라우저 데이터 삭제에 대비해 안전하게 저장해 두세요.';

    if (daysSinceBackup !== null && daysSinceBackup >= 7) {
      shouldShow = true;
      title = `🛡️ 마지막 백업 후 ${daysSinceBackup}일이 지났어요`;
      sub = '원터치로 최신 근무 기록을 안전하게 백업해 두세요.';
    } else if (isMonthEnd && (daysSinceBackup === null || daysSinceBackup >= 3)) {
      shouldShow = true;
      title = '📅 월말 근무 기록 백업 알림';
      sub = '이번 달 기록을 안전하게 파일로 보관해 두세요.';
    } else if (!state.lastBackupAt && (state.dirtySinceBackup >= 3 || recordCount >= 5)) {
      shouldShow = true;
      title = `🛡️ ${recordCount}일의 기록이 아직 백업되지 않았어요`;
      sub = '원터치 백업으로 JSON 파일을 저장해 두면 안전합니다.';
    }

    el.backupReminderTitle.textContent = title;
    el.backupReminderSub.textContent = sub;
    el.backupReminderBanner.classList.toggle('hidden', !shouldShow);
  }

  // ---------- Cloud Auto-Backup & Sync Engine ----------

  function buildCloudPayload() {
    return {
      workerName: state.workerName || '',
      theme: state.theme || 'navy',
      leaveCycleMode: state.leaveCycleMode === 'jan-dec' ? 'jan-dec' : 'mar-feb',
      updatedAt: state.updatedAt || new Date().toISOString(),
      mandatoryHoursByMonth: state.mandatoryHoursByMonth || {},
      mandatoryManualByMonth: state.mandatoryManualByMonth || {},
      totalAnnualLeaveByYear: state.totalAnnualLeaveByYear || {},
      usedLeaveOffsetByCycle: state.usedLeaveOffsetByCycle || {},
      records: state.records || {}
    };
  }

  function hasMeaningfulData(dataObj) {
    if (!dataObj || typeof dataObj !== 'object') return false;
    const recCount = dataObj.records ? Object.keys(dataObj.records).length : 0;
    const hasWorker = Boolean(dataObj.workerName && dataObj.workerName.trim());
    const hasMandatory = dataObj.mandatoryManualByMonth && Object.keys(dataObj.mandatoryManualByMonth).length > 0;
    const hasLeave = dataObj.totalAnnualLeaveByYear && Object.keys(dataObj.totalAnnualLeaveByYear).length > 0;
    const hasOffset = dataObj.usedLeaveOffsetByCycle && Object.keys(dataObj.usedLeaveOffsetByCycle).length > 0;
    return recCount > 0 || hasWorker || hasMandatory || hasLeave || hasOffset;
  }

  function applyCloudDataToLocal(cloudData) {
    if (!cloudData || typeof cloudData !== 'object') return;
    const clonedRecords = cloudData.records && typeof cloudData.records === 'object'
      ? JSON.parse(JSON.stringify(cloudData.records))
      : {};
    const migrated = migrateRecordsClockIn(clonedRecords);

    state = {
      workerName: typeof cloudData.workerName === 'string' ? cloudData.workerName : '',
      theme: cloudData.theme && THEME_META[cloudData.theme] ? cloudData.theme : (state.theme || 'navy'),
      leaveCycleMode: cloudData.leaveCycleMode === 'jan-dec' ? 'jan-dec' : 'mar-feb',
      updatedAt: typeof cloudData.updatedAt === 'string' ? cloudData.updatedAt : new Date().toISOString(),
      lastCloudSyncAt: new Date().toISOString(),
      pendingCloudUpload: migrated,
      lastBackupAt: new Date().toISOString(),
      backupSnoozeUntil: null,
      dirtySinceBackup: 0,
      mandatoryHoursByMonth:
        cloudData.mandatoryHoursByMonth && typeof cloudData.mandatoryHoursByMonth === 'object'
          ? { ...cloudData.mandatoryHoursByMonth }
          : {},
      mandatoryManualByMonth:
        cloudData.mandatoryManualByMonth && typeof cloudData.mandatoryManualByMonth === 'object'
          ? { ...cloudData.mandatoryManualByMonth }
          : {},
      totalAnnualLeaveByYear:
        cloudData.totalAnnualLeaveByYear && typeof cloudData.totalAnnualLeaveByYear === 'object'
          ? { ...cloudData.totalAnnualLeaveByYear }
          : {},
      usedLeaveOffsetByCycle:
        cloudData.usedLeaveOffsetByCycle && typeof cloudData.usedLeaveOffsetByCycle === 'object'
          ? { ...cloudData.usedLeaveOffsetByCycle }
          : {},
      records: clonedRecords
    };
    ensureMonthAutoMandatorySeeded(today.year, today.monthIndex, false);
    saveState({ skipCloud: !migrated, touchUpdatedAt: migrated });
    applyTheme(state.theme, false);
    if (selectedDateKey) loadDraftFromRecord(selectedDateKey);
    renderAll();
    renderCloudUI();
  }

  function mergeLocalAndCloud(localData, cloudData) {
    const localTime = localData.updatedAt ? new Date(localData.updatedAt).getTime() : 0;
    const cloudTime = cloudData.updatedAt ? new Date(cloudData.updatedAt).getTime() : 0;
    const preferLocal = localTime >= cloudTime;

    const mergedRecords = preferLocal
      ? { ...(cloudData.records || {}), ...(localData.records || {}) }
      : { ...(localData.records || {}), ...(cloudData.records || {}) };
    migrateRecordsClockIn(mergedRecords);

    const mergedMandatory = preferLocal
      ? { ...(cloudData.mandatoryHoursByMonth || {}), ...(localData.mandatoryHoursByMonth || {}) }
      : { ...(localData.mandatoryHoursByMonth || {}), ...(cloudData.mandatoryHoursByMonth || {}) };

    const mergedMandatoryManual = preferLocal
      ? { ...(cloudData.mandatoryManualByMonth || {}), ...(localData.mandatoryManualByMonth || {}) }
      : { ...(localData.mandatoryManualByMonth || {}), ...(cloudData.mandatoryManualByMonth || {}) };

    const mergedLeave = preferLocal
      ? { ...(cloudData.totalAnnualLeaveByYear || {}), ...(localData.totalAnnualLeaveByYear || {}) }
      : { ...(localData.totalAnnualLeaveByYear || {}), ...(cloudData.totalAnnualLeaveByYear || {}) };

    const mergedOffsets = preferLocal
      ? { ...(cloudData.usedLeaveOffsetByCycle || {}), ...(localData.usedLeaveOffsetByCycle || {}) }
      : { ...(localData.usedLeaveOffsetByCycle || {}), ...(cloudData.usedLeaveOffsetByCycle || {}) };

    return {
      workerName: preferLocal
        ? (localData.workerName || cloudData.workerName || '')
        : (cloudData.workerName || localData.workerName || ''),
      theme: preferLocal
        ? (localData.theme || cloudData.theme || 'navy')
        : (cloudData.theme || localData.theme || 'navy'),
      leaveCycleMode: preferLocal
        ? (localData.leaveCycleMode || cloudData.leaveCycleMode || 'mar-feb')
        : (cloudData.leaveCycleMode || localData.leaveCycleMode || 'mar-feb'),
      updatedAt: new Date().toISOString(),
      mandatoryHoursByMonth: mergedMandatory,
      mandatoryManualByMonth: mergedMandatoryManual,
      totalAnnualLeaveByYear: mergedLeave,
      usedLeaveOffsetByCycle: mergedOffsets,
      records: mergedRecords
    };
  }

  function formatShortTime(isoStr) {
    if (!isoStr) return '';
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return '';
    return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  }

  function renderCloudUI() {
    const pill = el.btnOpenCloud;
    const text = el.cloudStatusText;
    if (!pill || !text) return;

    pill.classList.remove('state-setup', 'state-ready', 'state-syncing', 'state-synced', 'state-offline');

    const cloudApi = window.LetsGoHomeCloud;
    const effective = cloudApi ? cloudApi.getEffectiveConfig() : { source: 'none', config: null };
    const isOnline = navigator.onLine !== false;

    if (!cloudState.configured) {
      pill.classList.add('state-setup');
      text.textContent = '☁️ 클라우드 백업 설정 필요';
    } else if (!cloudState.ready) {
      pill.classList.add('state-offline');
      text.textContent = isOnline ? '☁️ 클라우드 연결 확인 중...' : '📴 오프라인 모드 (로컬 저장 중)';
    } else if (!cloudState.user) {
      pill.classList.add('state-ready');
      text.textContent = '☁️ Google 로그인으로 자동 백업 시작';
    } else if (cloudState.syncing) {
      pill.classList.add('state-syncing');
      text.textContent = '🔄 클라우드 자동 백업 중...';
    } else if (!isOnline || state.pendingCloudUpload) {
      pill.classList.add('state-offline');
      text.textContent = '📴 오프라인 대기 (연결 시 자동 백업)';
    } else {
      pill.classList.add('state-synced');
      const hhmm = formatShortTime(state.lastCloudSyncAt);
      text.textContent = hhmm ? `☁️ Google 자동 백업됨 · ${hhmm}` : '☁️ Google 자동 백업 활성';
    }

    el.cloudUnconfiguredView.classList.toggle('hidden', cloudState.configured);
    el.cloudSignedOutView.classList.toggle('hidden', !cloudState.configured || Boolean(cloudState.user));
    el.cloudSignedInView.classList.toggle('hidden', !cloudState.configured || !cloudState.user);

    if (el.btnResetManualConfigOut) {
      el.btnResetManualConfigOut.classList.toggle('hidden', effective.source !== 'manual');
    }

    if (cloudState.user) {
      const u = cloudState.user;
      el.cloudUserName.textContent = u.displayName || 'Google 사용자';
      el.cloudUserEmail.textContent = u.email || '';

      if (u.photoURL) {
        el.cloudUserAvatar.src = u.photoURL;
        el.cloudUserAvatar.classList.remove('hidden');
        el.cloudUserAvatarFallback.classList.add('hidden');
      } else {
        el.cloudUserAvatar.classList.add('hidden');
        el.cloudUserAvatarFallback.textContent = (u.displayName || u.email || 'G').charAt(0).toUpperCase();
        el.cloudUserAvatarFallback.classList.remove('hidden');
      }

      if (cloudState.syncing) {
        el.cloudSyncDetailStatus.textContent = '동기화 중...';
        el.cloudBadgeLive.textContent = '동기화 중';
      } else if (!isOnline || state.pendingCloudUpload) {
        el.cloudSyncDetailStatus.textContent = '오프라인 대기 (연결 시 자동 업로드)';
        el.cloudBadgeLive.textContent = '대기 중';
      } else {
        el.cloudSyncDetailStatus.textContent = '최신 상태 (실시간 자동 백업)';
        el.cloudBadgeLive.textContent = '자동 백업 ON';
      }
      el.cloudLastSyncTime.textContent = formatBackupTimestamp(state.lastCloudSyncAt);
    }

    renderBackupReminderBanner();
  }

  function scheduleCloudUpload() {
    if (cloudSyncTimer) clearTimeout(cloudSyncTimer);
    if (!cloudState.user || !window.LetsGoHomeCloud || !window.LetsGoHomeCloud.isReady()) return;

    if (navigator.onLine === false) {
      renderCloudUI();
      return;
    }

    cloudSyncTimer = setTimeout(() => {
      flushCloudUpload(true);
    }, 650);
  }

  async function flushCloudUpload(silent = true) {
    const cloudApi = window.LetsGoHomeCloud;
    if (!cloudState.user || !cloudApi || !cloudApi.isReady()) return false;
    if (navigator.onLine === false) {
      renderCloudUI();
      if (!silent) showToast('오프라인 상태입니다. 인터넷 연결 시 자동 백업됩니다.', 'warn');
      return false;
    }

    cloudState.syncing = true;
    renderCloudUI();

    try {
      const payload = buildCloudPayload();
      await cloudApi.pushCloudState(cloudState.user.uid, payload);
      const nowIso = new Date().toISOString();
      state.lastCloudSyncAt = nowIso;
      state.lastBackupAt = nowIso;
      state.pendingCloudUpload = false;
      state.dirtySinceBackup = 0;
      saveState({ skipCloud: true, touchUpdatedAt: false });
      cloudState.syncing = false;
      cloudState.lastError = null;
      renderCloudUI();
      if (!silent) showToast('☁️ 클라우드에 최신 기록을 백업했습니다.');
      return true;
    } catch (err) {
      cloudState.syncing = false;
      cloudState.lastError = err;
      renderCloudUI();
      if (!silent) {
        showToast('클라우드 백업 실패: ' + ((err && err.message) || '권한 또는 네트워크를 확인해 주세요.'), 'warn', 2800);
      }
      return false;
    }
  }

  function openSyncConflictModal(cloudData) {
    cloudState.pendingConflictCloudData = cloudData;
    const localCount = Object.keys(state.records || {}).length;
    const cloudCount = cloudData && cloudData.records ? Object.keys(cloudData.records).length : 0;
    el.conflictLocalSummary.textContent = `${localCount}일 기록 (${formatBackupTimestamp(state.updatedAt)})`;
    el.conflictCloudSummary.textContent = `${cloudCount}일 기록 (${formatBackupTimestamp(cloudData.updatedAt)})`;
    openModal('syncConflictModal');
  }

  async function handleSignedInInitialSync(user) {
    const cloudApi = window.LetsGoHomeCloud;
    if (!user || !cloudApi || !cloudApi.isReady()) return;

    cloudState.syncing = true;
    renderCloudUI();

    try {
      const cloudData = await cloudApi.fetchCloudState(user.uid);
      const localHas = hasMeaningfulData(state);
      const cloudHas = hasMeaningfulData(cloudData);

      if (cloudHas && !localHas) {
        applyCloudDataToLocal(cloudData);
        showToast('☁️ 클라우드에서 근무·연차 기록을 자동 복구했습니다!', 'info', 2500);
      } else if (!cloudHas && localHas) {
        await flushCloudUpload(true);
        showToast('☁️ 현재 기기의 기록을 클라우드에 첫 자동 백업했습니다!', 'info', 2500);
      } else if (cloudHas && localHas) {
        const sameTimestamp = Boolean(cloudData.updatedAt && state.updatedAt && cloudData.updatedAt === state.updatedAt);
        if (sameTimestamp) {
          state.lastCloudSyncAt = new Date().toISOString();
          state.pendingCloudUpload = false;
          saveState({ skipCloud: true, touchUpdatedAt: false });
        } else if (!state.pendingCloudUpload && cloudData.updatedAt && (!state.updatedAt || cloudData.updatedAt > state.updatedAt)) {
          applyCloudDataToLocal(cloudData);
          showToast('☁️ 다른 기기에서 수정된 최신 기록을 불러왔습니다.');
        } else if (state.pendingCloudUpload && (!cloudData.updatedAt || (state.updatedAt && state.updatedAt > cloudData.updatedAt))) {
          await flushCloudUpload(true);
          showToast('☁️ 오프라인 변경 사항을 클라우드에 동기화했습니다.');
        } else {
          openSyncConflictModal(cloudData);
        }
      } else {
        state.lastCloudSyncAt = new Date().toISOString();
        state.pendingCloudUpload = false;
        saveState({ skipCloud: true, touchUpdatedAt: false });
      }

      cloudApi.subscribeCloudState(user.uid, (remoteData) => {
        if (!remoteData || !remoteData.updatedAt) return;
        if (remoteData.updatedAt === state.updatedAt) return;
        if (state.pendingCloudUpload) return;
        if (!state.updatedAt || remoteData.updatedAt > state.updatedAt) {
          applyCloudDataToLocal(remoteData);
          showToast('☁️ 다른 기기의 변경 사항이 자동 반영되었습니다.');
        }
      });
    } catch (err) {
      console.error('Initial cloud sync failed:', err);
      showToast('클라우드 동기화 확인 중 오류가 발생했습니다. Firestore 보안 규칙과 네트워크를 확인해 주세요.', 'warn', 3000);
    } finally {
      cloudState.syncing = false;
      renderCloudUI();
    }
  }

  function parseFirebaseConfigInput(rawText) {
    const trimmed = String(rawText || '').trim();
    if (!trimmed) throw new Error('Firebase 설정 내용을 붙여넣어 주세요.');
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start === -1 || end === -1 || end <= start) {
      throw new Error('중괄호 { ... } 형태의 firebaseConfig 내용을 붙여넣어 주세요.');
    }
    const objBody = trimmed.slice(start, end + 1);
    try {
      return JSON.parse(objBody);
    } catch {
      const normalized = objBody
        .replace(/\/\/[^\n]*/g, '')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/'/g, '"')
        .replace(/([{,]\s*)([a-zA-Z0-9_]+)\s*:/g, '$1"$2":')
        .replace(/,\s*}/g, '}');
      return JSON.parse(normalized);
    }
  }

  async function initCloudIntegration() {
    const cloudApi = window.LetsGoHomeCloud;
    if (!cloudApi) return;

    cloudState.configured = cloudApi.isConfigured();
    renderCloudUI();

    await cloudApi.init({
      onStatus: (status) => {
        cloudState.configured = Boolean(status.configured);
        cloudState.ready = Boolean(status.ready);
        renderCloudUI();
      },
      onAuthChange: (user) => {
        const prevUid = cloudState.user ? cloudState.user.uid : null;
        cloudState.user = user || null;
        renderCloudUI();
        if (user && user.uid !== prevUid) {
          handleSignedInInitialSync(user);
        }
      },
      onAuthError: (msg) => {
        showToast(msg, 'warn', 3200);
      }
    });
  }

  // ---------- Toast Notification ----------

  function showToast(message, variant = 'info', durationMs = 2000) {
    const item = document.createElement('div');
    item.className = `toast-item${variant === 'warn' ? ' toast-warn' : ''}`;
    item.textContent = message;
    el.toastContainer.appendChild(item);

    setTimeout(() => {
      item.classList.add('toast-out');
      setTimeout(() => {
        item.remove();
      }, 220);
    }, durationMs);
  }

  // ---------- Rendering ----------

  function renderProfileBar() {
    el.workerNameInput.value = state.workerName;
    const info = getEffectiveMandatoryInfo(viewYear, viewMonthIndex);
    if (document.activeElement !== el.mandatoryHoursInput) {
      el.mandatoryHoursInput.value = info.effectiveHours;
    }

    if (el.btnResetAutoMandatory) {
      el.btnResetAutoMandatory.classList.toggle('hidden', !info.isManual);
    }

    if (el.mandatorySubMeta) {
      let metaText = '';
      if (info.leaveDeductionMinutes > 0) {
        const deductLabel = info.leaveDeductionSummary || `휴가 ${info.leaveDeductionHours}h`;
        metaText = `기본 ${info.baseHours}h - ${deductLabel}`;
      } else if (info.isManual) {
        metaText = `수동 (자동 ${info.auto.recommendedHours}h)`;
      } else {
        metaText = `자동 · 평일 ${info.auto.weekdayWorkDays}일 (min ${info.auto.hoursA}/${info.auto.hoursB})`;
      }
      el.mandatorySubMeta.textContent = metaText;
      el.mandatorySubMeta.title = metaText;
    }
  }

  function renderCalendar() {
    el.btnCurrentMonthLabel.textContent = `${viewYear}년 ${viewMonthIndex + 1}월`;
    el.calendarGrid.innerHTML = '';

    const firstDayOfWeek = new Date(viewYear, viewMonthIndex, 1).getDay();
    const daysInMonth = new Date(viewYear, viewMonthIndex + 1, 0).getDate();
    const holidays = getKoreanHolidaysForYear(viewYear);

    for (let i = 0; i < firstDayOfWeek; i++) {
      const emptyCell = document.createElement('div');
      emptyCell.className = 'day-cell empty';
      el.calendarGrid.appendChild(emptyCell);
    }

    for (let day = 1; day <= daysInMonth; day++) {
      const dateKey = toDateKey(viewYear, viewMonthIndex, day);
      const dayOfWeek = (firstDayOfWeek + day - 1) % 7;
      const isHoliday = holidays.has(dateKey);
      const record = state.records[dateKey];
      const calc = computeDayWork(record);

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'day-cell';
      btn.dataset.date = dateKey;
      btn.setAttribute('aria-label', `${viewYear}년 ${viewMonthIndex + 1}월 ${day}일${isHoliday ? ' (공휴일)' : ''}`);

      if (dayOfWeek === 0) btn.classList.add('is-sun');
      if (dayOfWeek === 6) btn.classList.add('is-sat');
      if (isHoliday) btn.classList.add('is-holiday');
      if (dateKey === today.key) btn.classList.add('day-today');
      if (dateKey === selectedDateKey) btn.classList.add('day-selected');

      // Date Color Rules:
      // 종일 휴가 -> Purple
      // 완료 실근무 -> 일반은 8시간 기준, 반차는 4시간 기준 (초과 그린 / 일치 블루 / 미만 레드)
      // 반차 미입력 -> Purple + 반차 점
      if (calc.isFullLeave) {
        btn.classList.add('day-leave');
      } else if (calc.hasCompletedWork) {
        if (calc.totalMinutes > calc.targetMinutes) {
          btn.classList.add('day-over');
        } else if (calc.totalMinutes === calc.targetMinutes) {
          btn.classList.add('day-exact');
        } else {
          btn.classList.add('day-under');
        }
      } else if (calc.inProgress) {
        btn.classList.add('day-working');
      } else if (calc.isHalfLeave) {
        btn.classList.add('day-leave');
      }

      const circle = document.createElement('span');
      circle.className = 'day-circle';
      circle.textContent = String(day);

      if (calc.isHalfLeave) {
        const halfDot = document.createElement('span');
        halfDot.className = 'half-leave-dot';
        halfDot.title = calc.leave;
        circle.appendChild(halfDot);
      }

      btn.appendChild(circle);
      btn.addEventListener('click', () => handleDateClick(dateKey));
      el.calendarGrid.appendChild(btn);
    }
  }

  function renderDateActionPanel() {
    if (!selectedDateKey) {
      el.dateActionPanel.classList.add('hidden');
      return;
    }

    el.dateActionPanel.classList.remove('hidden');
    const info = parseDateKey(selectedDateKey);
    const record = state.records[selectedDateKey];
    const calc = computeDayWork(record);

    el.selectedDateLabel.textContent =
      `${info.year}년 ${info.monthIndex + 1}월 ${info.day}일 (${WEEKDAYS_KO[info.dayOfWeek]})`;

    if (calc.isSpecialLeave) {
      el.selectedDateBadge.textContent = '특별 휴가 (근로·연차 제외)';
    } else if (calc.isFullLeave) {
      el.selectedDateBadge.textContent = `${calc.leave} · 의무 -8시간`;
    } else if (calc.hasCompletedWork) {
      el.selectedDateBadge.textContent = calc.isHalfLeave
        ? `${calc.leave} · 실근무 ${formatHoursMinutes(calc.totalMinutes)}`
        : formatHoursMinutes(calc.totalMinutes);
    } else if (calc.inProgress) {
      el.selectedDateBadge.textContent = `근무 중 (${normalizeClockIn(record.clockIn)}~)`;
    } else if (calc.isHalfLeave) {
      el.selectedDateBadge.textContent = `${calc.leave} · 의무 -4시간`;
    } else {
      el.selectedDateBadge.textContent = '미입력';
    }

    if (!calc.isFullLeave && record && (record.clockIn || record.clockOut)) {
      const inDisp = normalizeClockIn(record.clockIn) || '--:--';
      const outLabel = record.clockOut
        ? (record.nextDay ? `익일 ${record.clockOut}` : record.clockOut)
        : '근무 중';
      el.workColSub.textContent = `${inDisp} ~ ${outLabel}`;
    } else if (!calc.isFullLeave && calc.otherSum > 0) {
      el.workColSub.textContent = `기타 근무 ${formatHoursMinutes(calc.otherSum)}`;
    } else if (calc.isFullLeave) {
      el.workColSub.textContent = `${calc.leave} 적용 중`;
    } else {
      el.workColSub.textContent = '출근·휴식·퇴근·기타 입력';
    }

    el.leaveColSub.textContent = calc.leave ? `${calc.leave} 적용 중` : '연차·반차·공가 선택';

    el.btnColWork.classList.toggle('active', activeColumn === 'work');
    el.btnColWork.setAttribute('aria-expanded', String(activeColumn === 'work'));
    el.btnColLeave.classList.toggle('active', activeColumn === 'leave');
    el.btnColLeave.setAttribute('aria-expanded', String(activeColumn === 'leave'));

    el.workInputArea.classList.toggle('hidden', activeColumn !== 'work');
    el.leaveInputArea.classList.toggle('hidden', activeColumn !== 'leave');

    if (activeColumn === 'work') {
      renderWorkForm();
    } else if (activeColumn === 'leave') {
      renderLeaveForm();
    }
  }

  function loadDraftFromRecord(dateKey) {
    draftDateKey = dateKey;
    const rec = state.records[dateKey] || {};
    setTimeFieldValue(el.inputClockIn, normalizeClockIn(rec.clockIn || ''));
    setTimeFieldValue(el.inputClockOut, rec.clockOut || '');
    el.inputNextDay.checked = Boolean(rec.nextDay);
    setTimeFieldValue(el.inputBreakStart, rec.pendingBreakStart || '');
    setTimeFieldValue(el.inputBreakEnd, '');
    setTimeFieldValue(el.inputOtherStart, rec.pendingOtherStart || '');
    setTimeFieldValue(el.inputOtherEnd, '');
    el.inputOtherMinutes.value = '';
    draftBreaks = Array.isArray(rec.breaks) ? JSON.parse(JSON.stringify(rec.breaks)) : [];
    draftOthers = Array.isArray(rec.others) ? JSON.parse(JSON.stringify(rec.others)) : [];
  }

  function renderWorkForm() {
    const rec = state.records[selectedDateKey] || {};
    const leave = rec.leave || '';

    const fullLeave = isFullDayLeave(leave);
    const halfLeave = isHalfDayLeave(leave);

    el.workFullLeaveNotice.classList.toggle('hidden', !fullLeave);
    if (isSpecialLeave(leave)) {
      el.workFullLeaveNotice.innerHTML =
        '특별 휴가(연차·의무근로 미포함)가 적용된 날짜입니다.<br />실근무 입력 시 <strong>휴가</strong>를 \'없음\'으로 변경하세요.';
    } else {
      el.workFullLeaveNotice.innerHTML =
        '연차/공가(의무 -8시간)가 적용된 날짜입니다.<br />실근무 입력 시 <strong>휴가</strong>를 \'없음\' 또는 \'반차\'로 변경하세요.';
    }
    el.workHalfLeaveNotice.classList.toggle('hidden', !halfLeave);
    if (halfLeave) {
      el.halfLeaveNoticeText.innerHTML =
        `${leave}(의무 -4시간) 적용 중 · 최소 4시간 근로 필요<br />입력한 휴식 시간만 차감 · 기타는 근무 시간 인정`;
    }
    if (el.breakRuleHint) {
      el.breakRuleHint.textContent = halfLeave
        ? '반차일: 입력한 휴식 시간만 차감'
        : '9h 미만 최소 30분 · 9h 이상 최소 60분 (휴식 기준)';
    }
    el.workFormFields.classList.toggle('disabled-fields', fullLeave);

    renderEntryChips();
    renderWorkPreview();
  }

  function getPendingMinutes(inputEl) {
    const raw = inputEl.value.trim();
    if (raw === '') return null;
    const val = Math.floor(Number(raw));
    if (!Number.isFinite(val) || val <= 0) return null;
    return val;
  }

  function getPendingBreakEntry() {
    const start = getTimeFieldValue(el.inputBreakStart);
    const end = getTimeFieldValue(el.inputBreakEnd);
    if (!start || !end) return null;
    const res = computeBreakInterval(start, end, el.inputNextDay.checked);
    if (!res.valid) return { invalid: true, reason: res.reason };
    return { invalid: false, entry: { start, end, minutes: res.minutes } };
  }

  function getPendingOtherIntervalEntry() {
    const start = getTimeFieldValue(el.inputOtherStart);
    const end = getTimeFieldValue(el.inputOtherEnd);
    if (!start || !end) return null;
    const res = computeBreakInterval(start, end, el.inputNextDay.checked);
    if (!res.valid) return { invalid: true, reason: res.reason };
    return { invalid: false, entry: { start, end, minutes: res.minutes } };
  }

  function buildDraftPreviewRecord() {
    const rec = state.records[selectedDateKey] || {};
    const pendingBreak = getPendingBreakEntry();
    const pendingOtherInterval = getPendingOtherIntervalEntry();
    const pendingOther = getPendingMinutes(el.inputOtherMinutes);
    const breaks = [...draftBreaks];
    if (pendingBreak && !pendingBreak.invalid) {
      breaks.push(pendingBreak.entry);
    }
    const others = [...draftOthers];
    if (pendingOtherInterval && !pendingOtherInterval.invalid) {
      others.push(pendingOtherInterval.entry);
    }
    if (pendingOther) {
      others.push(pendingOther);
    }

    return {
      clockIn: normalizeClockIn(getTimeFieldValue(el.inputClockIn)),
      clockOut: getTimeFieldValue(el.inputClockOut),
      nextDay: el.inputNextDay.checked,
      breaks,
      others,
      pendingBreakStart: getTimeFieldValue(el.inputBreakStart) && !getTimeFieldValue(el.inputBreakEnd)
        ? getTimeFieldValue(el.inputBreakStart)
        : '',
      pendingOtherStart: getTimeFieldValue(el.inputOtherStart) && !getTimeFieldValue(el.inputOtherEnd)
        ? getTimeFieldValue(el.inputOtherStart)
        : '',
      leave: rec.leave || ''
    };
  }

  function renderEntryChips() {
    const pendingBreak = getPendingBreakEntry();
    const pendingBreakMin = pendingBreak && !pendingBreak.invalid ? pendingBreak.entry.minutes : 0;
    const pendingOtherInterval = getPendingOtherIntervalEntry();
    const pendingOtherIntervalMin = pendingOtherInterval && !pendingOtherInterval.invalid ? pendingOtherInterval.entry.minutes : 0;
    const pendingOtherMin = getPendingMinutes(el.inputOtherMinutes) || 0;
    const breakSum = sumBreaks(draftBreaks) + pendingBreakMin;
    const otherSum = sumOthers(draftOthers) + pendingOtherIntervalMin + pendingOtherMin;

    el.breakSumLive.textContent = `합계 ${breakSum}분`;
    el.otherSumLive.textContent = `합계 ${otherSum}분`;

    el.breakEntryList.innerHTML = '';
    draftBreaks.forEach((entry, idx) => {
      const chip = document.createElement('span');
      chip.className = 'entry-chip';
      const labelSpan = document.createElement('span');
      labelSpan.textContent = formatBreakEntryLabel(entry);
      chip.appendChild(labelSpan);

      const rm = document.createElement('button');
      rm.type = 'button';
      rm.setAttribute('aria-label', `휴식 ${formatBreakEntryLabel(entry)} 삭제`);
      rm.textContent = '×';
      rm.addEventListener('click', () => {
        draftBreaks.splice(idx, 1);
        renderEntryChips();
        renderWorkPreview();
        autoSaveWorkDraft();
      });
      chip.appendChild(rm);
      el.breakEntryList.appendChild(chip);
    });

    el.otherEntryList.innerHTML = '';
    draftOthers.forEach((entry, idx) => {
      const chip = document.createElement('span');
      chip.className = 'entry-chip other-chip';
      const labelSpan = document.createElement('span');
      labelSpan.textContent = formatBreakEntryLabel(entry);
      chip.appendChild(labelSpan);

      const rm = document.createElement('button');
      rm.type = 'button';
      rm.setAttribute('aria-label', `기타 ${formatBreakEntryLabel(entry)} 삭제`);
      rm.textContent = '×';
      rm.addEventListener('click', () => {
        draftOthers.splice(idx, 1);
        renderEntryChips();
        renderWorkPreview();
        autoSaveWorkDraft();
      });
      chip.appendChild(rm);
      el.otherEntryList.appendChild(chip);
    });
  }

  function renderWorkPreview() {
    const pendingBreak = getPendingBreakEntry();
    const pendingBreakMin = pendingBreak && !pendingBreak.invalid ? pendingBreak.entry.minutes : 0;
    const pendingOtherInterval = getPendingOtherIntervalEntry();
    const pendingOtherIntervalMin = pendingOtherInterval && !pendingOtherInterval.invalid ? pendingOtherInterval.entry.minutes : 0;
    const pendingOtherMin = getPendingMinutes(el.inputOtherMinutes) || 0;
    el.breakSumLive.textContent = `합계 ${sumBreaks(draftBreaks) + pendingBreakMin}분`;
    el.otherSumLive.textContent = `합계 ${sumOthers(draftOthers) + pendingOtherIntervalMin + pendingOtherMin}분`;

    el.workPreviewBox.classList.remove('is-warn');

    if (pendingBreak && pendingBreak.invalid) {
      el.workPreviewBox.classList.remove('hidden');
      el.workPreviewBox.classList.add('is-warn');
      el.workPreviewText.textContent = pendingBreak.reason === 'zero'
        ? '⚠ 휴식 시작과 휴식 종료 시간이 같습니다.'
        : '⚠ 휴식 종료 시간이 휴식 시작 시간보다 빠릅니다.';
      return;
    }

    if (pendingOtherInterval && pendingOtherInterval.invalid) {
      el.workPreviewBox.classList.remove('hidden');
      el.workPreviewBox.classList.add('is-warn');
      el.workPreviewText.textContent = pendingOtherInterval.reason === 'zero'
        ? '⚠ 기타 시작과 기타 종료 시간이 같습니다.'
        : '⚠ 기타 종료 시간이 기타 시작 시간보다 빠릅니다.';
      return;
    }

    const previewRecord = buildDraftPreviewRecord();
    const calc = computeDayWork(previewRecord);

    if (calc.invalidTimeOrder) {
      el.workPreviewBox.classList.remove('hidden');
      el.workPreviewBox.classList.add('is-warn');
      el.workPreviewText.innerHTML =
        '<span class="preview-line-main">⚠ 퇴근 시간이 출근 시간보다 빠릅니다.</span><span class="preview-line-sub">자정 이후 퇴근 시 "익일 퇴근"을 체크하세요.</span>';
      return;
    }

    if (previewRecord.clockIn && previewRecord.clockOut) {
      el.workPreviewBox.classList.remove('hidden');
      let otherNote = '';
      if (calc.otherAddedMinutes > 0 && calc.otherInsideMinutes > 0) {
        otherNote = ` · 외부 +${calc.otherAddedMinutes}분 (체류내 ${calc.otherInsideMinutes}분 포함)`;
      } else if (calc.otherAddedMinutes > 0) {
        otherNote = ` · 외부 +${calc.otherAddedMinutes}분 합산`;
      } else if (calc.otherInsideMinutes > 0) {
        otherNote = ` · 체류내 외근 ${calc.otherInsideMinutes}분 (중복 제외)`;
      }

      if (calc.isHalfLeave) {
        if (calc.isUnderHalfTarget) {
          el.workPreviewBox.classList.add('is-warn');
          el.workPreviewText.innerHTML =
            `<span class="preview-line-main">⚠ 근로 시간이 4시간 미만입니다.</span><span class="preview-line-sub">현재 실근무 ${formatHoursMinutes(calc.actualWorkMinutes)} · 휴식 ${calc.rawBreakSum}분 차감${otherNote}</span>`;
        } else {
          el.workPreviewText.innerHTML =
            `<span class="preview-line-main">${calc.leave} 실근무 인정: ${formatHoursMinutes(calc.actualWorkMinutes)}</span><span class="preview-line-sub">휴식 ${calc.rawBreakSum}분 차감${otherNote} · 의무 -4시간 별도</span>`;
        }
        return;
      }

      const breakSub = calc.deductionAutoAdjusted
        ? `총체류 ${calc.totalStayMinutes >= STAY_LONG_THRESHOLD_MINUTES ? '9h 이상' : '9h 미만'} · 휴식 ${calc.minDeductionRule}분 공제`
        : `휴식 ${calc.effectiveDeduction}분 차감`;
      el.workPreviewText.innerHTML =
        `<span class="preview-line-main">예상 실제 업무 시간: ${formatHoursMinutes(calc.totalMinutes)}</span><span class="preview-line-sub">${breakSub}${otherNote}</span>`;
      return;
    }

    if (calc.inProgress && calc.expectedClockOut) {
      el.workPreviewBox.classList.remove('hidden');
      const targetLabel = calc.isHalfLeave ? '4시간' : '8시간';
      let otherNote = '';
      if (calc.otherAddedMinutes > 0) {
        otherNote = ` · 외부 +${calc.otherAddedMinutes}분 반영`;
      } else if (calc.otherInsideMinutes > 0) {
        otherNote = ` · 체류내 외근 ${calc.otherInsideMinutes}분 포함`;
      }
      el.workPreviewText.innerHTML =
        `<span class="preview-line-main">🏠 ${targetLabel} 기준 예상 퇴근: ${calc.expectedClockOut}</span><span class="preview-line-sub">예상 휴식 ${calc.expectedBreakNote}분${otherNote}</span>`;
      return;
    }

    if (calc.hasCompletedWork && calc.isFullDayExternal) {
      el.workPreviewBox.classList.remove('hidden');
      if (calc.isHalfLeave) {
        if (calc.isUnderHalfTarget) {
          el.workPreviewBox.classList.add('is-warn');
          el.workPreviewText.innerHTML =
            `<span class="preview-line-main">⚠ 근로 시간이 4시간 미만입니다.</span><span class="preview-line-sub">외부 근무 ${formatHoursMinutes(calc.actualWorkMinutes)} · 휴식 ${calc.rawBreakSum}분 차감</span>`;
        } else {
          el.workPreviewText.innerHTML =
            `<span class="preview-line-main">${calc.leave} 외부 실근무: ${formatHoursMinutes(calc.actualWorkMinutes)}</span><span class="preview-line-sub">휴식 ${calc.rawBreakSum}분 차감 · 의무 -4시간 별도</span>`;
        }
      } else {
        const extBreakSub = calc.deductionAutoAdjusted
          ? '종일 외근·출장(9h 이상 기준) · 휴식 60분 공제'
          : `종일 외근·출장 · 휴식 ${calc.effectiveDeduction}분 차감`;
        el.workPreviewText.innerHTML =
          `<span class="preview-line-main">종일 외근·출장 업무 시간: ${formatHoursMinutes(calc.totalMinutes)}</span><span class="preview-line-sub">${extBreakSub}</span>`;
      }
      return;
    }

    el.workPreviewBox.classList.add('hidden');
  }

  function renderLeaveForm() {
    const rec = state.records[selectedDateKey] || {};
    const leave = rec.leave || '';
    el.selectLeaveType.value = leave;
    updateLeaveHelpText(leave);
  }

  function updateLeaveHelpText(leave) {
    if (leave === '특별 휴가') {
      el.leaveHelpText.innerHTML =
        '특별 휴가(근속·난임·가족돌봄 등) 선택됨<br />연차 사용과 월 의무·업무 시간에 포함되지 않습니다.';
    } else if (leave === '연차' || leave === '공가') {
      el.leaveHelpText.innerHTML =
        leave === '공가'
          ? '공가 선택됨 · 월 의무 근로 시간 -8시간<br />연차에서는 차감되지 않습니다.'
          : '연차 선택됨 · 월 의무 근로 시간 -8시간<br />연차 1일이 차감됩니다.';
    } else if (leave === '오전 반차' || leave === '오후 반차') {
      el.leaveHelpText.innerHTML =
        `${leave} 선택됨 · 월 의무 -4시간 · 연차 0.5일 차감<br />'업무' 탭 실근무(최소 4h)가 잔여 시간에서 차감됩니다.`;
    } else {
      el.leaveHelpText.textContent = '휴가를 선택하면 의무 근로 시간과 연차 현황에 자동 반영됩니다.';
    }
  }

  function renderInfoCard() {
    const stats = computeMonthStats(viewYear, viewMonthIndex);
    el.infoMonthScope.textContent = `${viewYear}년 ${viewMonthIndex + 1}월`;

    // 1. 총 업무 수행 시간
    el.statTotalWork.textContent = formatHoursMinutesFull(stats.totalMinutes);
    el.statWorkDaysSub.textContent = `실근무 ${stats.workDays}일`;

    // 2. 일 평균 업무 시간
    el.statAvgWork.textContent = formatHoursMinutesFull(stats.avgMinutes);

    // 3. 잔여 근로 시간
    if (stats.remainingMinutes > 0) {
      el.statRemainingWork.textContent = formatHoursMinutesFull(stats.remainingMinutes);
      el.statRemainingSub.textContent = `유효 의무 ${stats.mandatoryHours}시간 기준`;
    } else if (stats.remainingMinutes === 0) {
      el.statRemainingWork.textContent = '0시간 0분';
      el.statRemainingSub.textContent = '의무 근로 시간 달성!';
    } else {
      el.statRemainingWork.textContent = '0시간';
      el.statRemainingSub.textContent = `${formatHoursMinutes(Math.abs(stats.remainingMinutes))} 초과 달성`;
    }

    // 4. 8시간 기준 누적 (반차는 4시간 기준)
    el.statOverUnder.textContent = formatSignedMinutes(stats.overUnderMinutes);
    el.statDeltaCard.classList.toggle('is-positive', stats.overUnderMinutes > 0);
    el.statDeltaCard.classList.toggle('is-zero', stats.overUnderMinutes === 0);
    el.statDeltaCard.classList.toggle('is-negative', stats.overUnderMinutes < 0);
    if (stats.overUnderMinutes > 0) {
      el.statOverUnderSub.textContent = '기준 대비 초과 근무';
    } else if (stats.overUnderMinutes < 0) {
      el.statOverUnderSub.textContent = '기준 대비 부족 시간';
    } else {
      el.statOverUnderSub.textContent = '일 기준 시간 일치';
    }

    // 4-B. 연간 연차 현황 (총 연차 · 사용 연차 직접 입력 + 자동 연동)
    const leaveStats = computeAnnualLeaveStats(viewYear, viewMonthIndex);
    if (el.annualLeaveYearBadge) {
      el.annualLeaveYearBadge.textContent = `${leaveStats.periodLabel} · 공가·특별 제외`;
    }
    document.querySelectorAll('.leave-cycle-btn').forEach((btn) => {
      const isActive = btn.dataset.cycleMode === leaveStats.mode;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-pressed', String(isActive));
    });
    if (el.totalAnnualLeaveInput && document.activeElement !== el.totalAnnualLeaveInput) {
      el.totalAnnualLeaveInput.value = leaveStats.totalDays;
    }
    if (el.usedAnnualLeaveInput && document.activeElement !== el.usedAnnualLeaveInput) {
      el.usedAnnualLeaveInput.value = leaveStats.usedDays;
    }
    if (el.statRemainingLeave) {
      el.statRemainingLeave.textContent = formatLeaveDays(leaveStats.remainingDays);
    }
    if (el.statRemainingLeaveBox) {
      el.statRemainingLeaveBox.classList.toggle('is-leave-ok', leaveStats.remainingDays > 0);
      el.statRemainingLeaveBox.classList.toggle('is-leave-zero', leaveStats.remainingDays === 0);
      el.statRemainingLeaveBox.classList.toggle('is-leave-over', leaveStats.remainingDays < 0);
    }
    if (el.usedLeaveOffsetRow && el.usedLeaveOffsetText) {
      const hasOffset = leaveStats.manualOffset !== 0;
      el.usedLeaveOffsetRow.classList.toggle('hidden', !hasOffset);
      if (hasOffset) {
        const sign = leaveStats.manualOffset > 0 ? '+' : '';
        el.usedLeaveOffsetText.textContent =
          `기사용 보정 ${sign}${leaveStats.manualOffset}일 · 캘린더 ${leaveStats.calendarUsedDays}일`;
      }
    }

    // 5. Daily detail ("오늘 업무 시간" or selected date)
    const targetKey = selectedDateKey || today.key;
    const isToday = targetKey === today.key;
    const dInfo = parseDateKey(targetKey);
    const record = state.records[targetKey];
    const calc = computeDayWork(record);

    el.btnJumpToTodayInfo.classList.toggle('hidden', isToday);
    el.dailyDateNum.textContent = pad2(dInfo.day);
    el.dailyDayWeek.textContent = WEEKDAYS_EN[dInfo.dayOfWeek];
    el.dailyWorkTitle.textContent = isToday
      ? '오늘 업무 시간'
      : `${dInfo.monthIndex + 1}월 ${dInfo.day}일 업무 시간`;

    if (calc.leave) {
      el.dailyLeaveTag.textContent = calc.leave;
      el.dailyLeaveTag.classList.remove('hidden');
    } else {
      el.dailyLeaveTag.classList.add('hidden');
    }

    const isUnderTarget =
      calc.hasCompletedWork &&
      !calc.isFullLeave &&
      calc.totalMinutes < calc.targetMinutes;
    if (el.todayHighlightCard) {
      el.todayHighlightCard.classList.toggle('is-under-8h', isUnderTarget);
    }

    if (calc.isSpecialLeave) {
      el.statTodayWork.textContent = '특별 휴가';
      el.statExpectedOut.textContent = '연차 · 의무 근로 시간 미포함';
      el.statExpectedOut.classList.remove('hidden');
    } else if (calc.isFullLeave) {
      el.statTodayWork.textContent = `${calc.leave} (의무 -8시간)`;
      el.statExpectedOut.textContent = '월 의무 근로 시간에서 8시간 차감됨';
      el.statExpectedOut.classList.remove('hidden');
    } else if (calc.hasCompletedWork) {
      el.statTodayWork.textContent = formatHoursMinutes(calc.totalMinutes);
      if (calc.isHalfLeave) {
        const warnPrefix = calc.isUnderHalfTarget ? '⚠️ 4시간 미만 · ' : '';
        el.statExpectedOut.textContent = `${warnPrefix}${calc.leave}(의무 -4h) · 실근무 인정`;
        el.statExpectedOut.classList.remove('hidden');
      } else {
        el.statExpectedOut.classList.add('hidden');
      }
    } else if (calc.inProgress) {
      el.statTodayWork.textContent = calc.isHalfLeave ? '반차 · 근무 중' : '근무 중';
      if (calc.expectedClockOut) {
        const targetLabel = calc.isHalfLeave ? '4시간' : '8시간';
        el.statExpectedOut.textContent = `🏠 ${targetLabel} 기준 예상 퇴근: ${calc.expectedClockOut}`;
        el.statExpectedOut.classList.remove('hidden');
      } else {
        el.statExpectedOut.classList.add('hidden');
      }
    } else if (calc.isHalfLeave) {
      el.statTodayWork.textContent = `${calc.leave} (의무 -4시간)`;
      el.statExpectedOut.textContent = '출·퇴근 입력 시 실근무 시간이 추가 차감됩니다';
      el.statExpectedOut.classList.remove('hidden');
    } else {
      el.statTodayWork.textContent = '미입력';
      el.statExpectedOut.classList.add('hidden');
    }

    // 4 Daily Fields: 출근, 휴식, 퇴근, 기타
    const showWorkFields = !calc.isFullLeave && Boolean(record);
    const displayClockIn = showWorkFields && record.clockIn ? normalizeClockIn(record.clockIn) : '';
    el.infoClockIn.textContent = displayClockIn || '--:--';
    el.infoClockOut.textContent =
      showWorkFields && record.clockOut
        ? (record.nextDay ? `익일 ${record.clockOut}` : record.clockOut)
        : '--:--';

    // 휴식 display
    if (calc.hasCompletedWork && !calc.isHalfLeave) {
      el.infoBreak.textContent = formatHoursMinutes(calc.effectiveBreak);
      if (calc.deductionAutoAdjusted) {
        el.infoBreakSub.textContent = `최소 ${calc.minDeductionRule}분 기준 자동 적용`;
      } else if (record && Array.isArray(record.breaks) && record.breaks.length > 0) {
        const first = record.breaks[0];
        if (record.breaks.length === 1 && first && typeof first === 'object' && first.start && first.end) {
          el.infoBreakSub.textContent = `${first.start}~${first.end}`;
        } else if (record.breaks.length > 1) {
          el.infoBreakSub.textContent = `${record.breaks.length}건 합산 (${calc.rawBreakSum}분)`;
        } else {
          el.infoBreakSub.textContent = calc.deductionExceeded ? `${calc.minDeductionRule}분 초과 합산` : '';
        }
      } else {
        el.infoBreakSub.textContent = '';
      }
    } else if (calc.rawBreakSum > 0) {
      el.infoBreak.textContent = formatHoursMinutes(calc.rawBreakSum);
      if (record && Array.isArray(record.breaks) && record.breaks.length === 1 && typeof record.breaks[0] === 'object') {
        el.infoBreakSub.textContent = `${record.breaks[0].start}~${record.breaks[0].end}`;
      } else if (record && Array.isArray(record.breaks) && record.breaks.length > 1) {
        el.infoBreakSub.textContent = `${record.breaks.length}건 합산`;
      } else {
        el.infoBreakSub.textContent = '';
      }
    } else if (record && record.pendingBreakStart) {
      el.infoBreak.textContent = '휴식 중';
      el.infoBreakSub.textContent = `${record.pendingBreakStart}~`;
    } else {
      el.infoBreak.textContent = '0분';
      el.infoBreakSub.textContent = '';
    }

    // 기타 display
    if (calc.otherSum > 0) {
      el.infoOther.textContent = formatHoursMinutes(calc.otherSum);
      if (record && Array.isArray(record.others) && record.others.length === 1 && typeof record.others[0] === 'object' && record.others[0].start && record.others[0].end) {
        el.infoOtherSub.textContent = `${record.others[0].start}~${record.others[0].end}`;
      } else if (record && Array.isArray(record.others) && record.others.length > 1) {
        const parts = record.others.map((e) => getBreakEntryMinutes(e));
        el.infoOtherSub.textContent = `합산 (${parts.join('+')})`;
      } else {
        el.infoOtherSub.textContent = '';
      }
    } else if (record && record.pendingOtherStart) {
      el.infoOther.textContent = '기타 중';
      el.infoOtherSub.textContent = `${record.pendingOtherStart}~`;
    } else {
      el.infoOther.textContent = '0분';
      el.infoOtherSub.textContent = '';
    }
  }

  function renderAll() {
    renderProfileBar();
    renderCalendar();
    renderDateActionPanel();
    renderInfoCard();
    renderBackupStatusUI();
  }

  // ---------- Interaction Handlers ----------

  let dailyScrollTimer = null;
  let dailyScrollFallbackTimer = null;

  function scrollToDailyWorkArea() {
    const target = el.infoSection || el.todayHighlightCard;
    if (!target) return;

    if (dailyScrollTimer) clearTimeout(dailyScrollTimer);
    if (dailyScrollFallbackTimer) clearTimeout(dailyScrollFallbackTimer);

    if (document.activeElement && typeof document.activeElement.blur === 'function') {
      document.activeElement.blur();
    }

    const getScrollY = () =>
      window.scrollY || window.pageYOffset || document.documentElement.scrollTop || document.body.scrollTop || 0;

    const calcTargetTop = () => Math.max(0, Math.round(target.getBoundingClientRect().top + getScrollY() - 10));

    // 1) 모바일 사용자 제스처(click) 안에서 즉시 스크롤 시작
    const initialTop = calcTargetTop();
    if (typeof target.scrollIntoView === 'function') {
      try {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } catch (err) {
        target.scrollIntoView(true);
      }
    } else {
      window.scrollTo(0, initialTop);
    }

    // 2) 패널 열림 애니메이션 반영 후 정밀 위치 보정
    dailyScrollTimer = setTimeout(() => {
      const rectTop = target.getBoundingClientRect().top;
      if (Math.abs(rectTop - 10) > 24) {
        const refinedTop = calcTargetTop();
        try {
          window.scrollTo({ top: refinedTop, behavior: 'smooth' });
        } catch (err) {
          window.scrollTo(0, refinedTop);
        }
      }
    }, 120);

    // 3) smooth 스크롤이 차단된 모바일 환경 최종 즉시 보정
    dailyScrollFallbackTimer = setTimeout(() => {
      const rectTop = target.getBoundingClientRect().top;
      if (rectTop > 80 || rectTop < -80) {
        window.scrollTo(0, calcTargetTop());
      }
    }, 340);
  }

  function handleDateClick(dateKey) {
    const isNewlySelected = selectedDateKey !== dateKey;
    if (!isNewlySelected) {
      selectedDateKey = null;
      activeColumn = null;
    } else {
      selectedDateKey = dateKey;
      activeColumn = null;
      loadDraftFromRecord(dateKey);
    }
    renderCalendar();
    renderDateActionPanel();
    renderInfoCard();
    if (isNewlySelected) {
      scrollToDailyWorkArea();
    }
  }

  function addBreakIntervalEntry() {
    const start = getTimeFieldValue(el.inputBreakStart);
    const end = getTimeFieldValue(el.inputBreakEnd);
    if (!start || !end) {
      showToast('휴식 시작과 휴식 종료 시간을 모두 입력해 주세요.', 'warn');
      return;
    }
    const res = computeBreakInterval(start, end, el.inputNextDay.checked);
    if (!res.valid) {
      showToast(
        res.reason === 'zero'
          ? '휴식 시작과 종료 시간이 같습니다.'
          : '휴식 종료 시간이 시작 시간보다 빠릅니다.',
        'warn',
        2200
      );
      return;
    }

    draftBreaks.push({ start, end, minutes: res.minutes });
    setTimeFieldValue(el.inputBreakStart, '');
    setTimeFieldValue(el.inputBreakEnd, '');
    renderEntryChips();
    renderWorkPreview();
    autoSaveWorkDraft();
    showToast(`휴식 구간 ${start}~${end} (${res.minutes}분) 추가됨`);
  }

  function addOtherIntervalEntry() {
    const start = getTimeFieldValue(el.inputOtherStart);
    const end = getTimeFieldValue(el.inputOtherEnd);
    if (!start || !end) {
      showToast('기타 시작과 기타 종료 시간을 모두 입력해 주세요.', 'warn');
      return;
    }
    const res = computeBreakInterval(start, end, el.inputNextDay.checked);
    if (!res.valid) {
      showToast(
        res.reason === 'zero'
          ? '기타 시작과 종료 시간이 같습니다.'
          : '기타 종료 시간이 시작 시간보다 빠릅니다.',
        'warn',
        2200
      );
      return;
    }

    draftOthers.push({ start, end, minutes: res.minutes });
    setTimeFieldValue(el.inputOtherStart, '');
    setTimeFieldValue(el.inputOtherEnd, '');
    renderEntryChips();
    renderWorkPreview();
    autoSaveWorkDraft();
    showToast(`기타 구간 ${start}~${end} (${res.minutes}분) 추가됨`);
  }

  function addOtherEntry(minutes) {
    const val = Math.floor(Number(minutes));
    if (!Number.isFinite(val) || val <= 0) {
      showToast('1분 이상의 숫자를 입력해 주세요.', 'warn');
      return;
    }
    draftOthers.push(val);
    el.inputOtherMinutes.value = '';
    renderEntryChips();
    renderWorkPreview();
    autoSaveWorkDraft();
  }

  function autoSaveWorkDraft() {
    if (!selectedDateKey || draftDateKey !== selectedDateKey) return;
    const existing = state.records[selectedDateKey] || {};
    const leave = existing.leave || '';
    if (isFullDayLeave(leave)) return;

    const draftRec = buildDraftPreviewRecord();
    const inMin = parseTimeToMinutes(draftRec.clockIn);
    const outMin = parseTimeToMinutes(draftRec.clockOut);
    if (inMin !== null && outMin !== null && !draftRec.nextDay && outMin < inMin) {
      return;
    }

    const hasAnyData = Boolean(
      draftRec.clockIn ||
      draftRec.clockOut ||
      draftRec.breaks.length > 0 ||
      draftRec.others.length > 0 ||
      draftRec.pendingBreakStart ||
      draftRec.pendingOtherStart ||
      leave
    );

    if (!hasAnyData) {
      if (state.records[selectedDateKey]) {
        delete state.records[selectedDateKey];
      } else {
        return;
      }
    } else {
      state.records[selectedDateKey] = {
        clockIn: draftRec.clockIn,
        clockOut: draftRec.clockOut,
        nextDay: draftRec.nextDay,
        breaks: draftRec.breaks,
        others: draftRec.others,
        pendingBreakStart: draftRec.pendingBreakStart,
        pendingOtherStart: draftRec.pendingOtherStart,
        leave
      };
    }

    saveState();
    renderCalendar();
    renderDateActionPanel();
    renderInfoCard();
    renderBackupStatusUI();
  }

  function handleSaveWork() {
    if (!selectedDateKey) return;

    const startVal = getTimeFieldValue(el.inputBreakStart);
    const endVal = getTimeFieldValue(el.inputBreakEnd);
    let pendingBreakStart = '';

    if (startVal && endVal) {
      const res = computeBreakInterval(startVal, endVal, el.inputNextDay.checked);
      if (!res.valid) {
        showToast(
          res.reason === 'zero'
            ? '휴식 시작과 종료 시간이 같습니다.'
            : '휴식 종료 시간이 시작 시간보다 빠릅니다.',
          'warn',
          2400
        );
        return;
      }
      draftBreaks.push({ start: startVal, end: endVal, minutes: res.minutes });
      setTimeFieldValue(el.inputBreakStart, '');
      setTimeFieldValue(el.inputBreakEnd, '');
    } else if (!startVal && endVal) {
      showToast('휴식 시작 시간을 함께 입력해 주세요.', 'warn', 2200);
      return;
    } else if (startVal && !endVal) {
      pendingBreakStart = startVal;
    }

    const otherStartVal = getTimeFieldValue(el.inputOtherStart);
    const otherEndVal = getTimeFieldValue(el.inputOtherEnd);
    let pendingOtherStart = '';

    if (otherStartVal && otherEndVal) {
      const res = computeBreakInterval(otherStartVal, otherEndVal, el.inputNextDay.checked);
      if (!res.valid) {
        showToast(
          res.reason === 'zero'
            ? '기타 시작과 종료 시간이 같습니다.'
            : '기타 종료 시간이 시작 시간보다 빠릅니다.',
          'warn',
          2400
        );
        return;
      }
      draftOthers.push({ start: otherStartVal, end: otherEndVal, minutes: res.minutes });
      setTimeFieldValue(el.inputOtherStart, '');
      setTimeFieldValue(el.inputOtherEnd, '');
    } else if (!otherStartVal && otherEndVal) {
      showToast('기타 시작 시간을 함께 입력해 주세요.', 'warn', 2200);
      return;
    } else if (otherStartVal && !otherEndVal) {
      pendingOtherStart = otherStartVal;
    }

    const pendingOther = getPendingMinutes(el.inputOtherMinutes);
    if (pendingOther !== null) {
      draftOthers.push(pendingOther);
      el.inputOtherMinutes.value = '';
    }

    const rawClockIn = getTimeFieldValue(el.inputClockIn);
    const clockIn = normalizeClockIn(rawClockIn);
    if (rawClockIn && rawClockIn !== clockIn) {
      setTimeFieldValue(el.inputClockIn, clockIn);
    }
    const clockOut = getTimeFieldValue(el.inputClockOut);
    const nextDay = el.inputNextDay.checked;

    const existing = state.records[selectedDateKey] || {};
    const leave = existing.leave || '';

    const inMin = parseTimeToMinutes(clockIn);
    const outMin = parseTimeToMinutes(clockOut);
    if (inMin !== null && outMin !== null && !nextDay && outMin < inMin) {
      showToast('퇴근 시간이 출근 시간보다 빠릅니다. 익일 퇴근을 확인해 주세요.', 'warn', 2500);
      return;
    }

    const finalBreaks = JSON.parse(JSON.stringify(draftBreaks));
    const finalOthers = JSON.parse(JSON.stringify(draftOthers));

    if (!clockIn && !clockOut && finalBreaks.length === 0 && finalOthers.length === 0 && !pendingBreakStart && !pendingOtherStart && !leave) {
      delete state.records[selectedDateKey];
      saveState();
      renderAll();
      showToast('기록이 비어 있어 삭제되었습니다.');
      return;
    }

    const updatedRecord = {
      clockIn,
      clockOut,
      nextDay,
      breaks: finalBreaks,
      others: finalOthers,
      pendingBreakStart,
      pendingOtherStart,
      leave
    };

    const calc = computeDayWork(updatedRecord);
    state.records[selectedDateKey] = updatedRecord;
    state.dirtySinceBackup = (state.dirtySinceBackup || 0) + 1;
    saveState();
    renderAll();

    if (calc.isHalfLeave && calc.hasCompletedWork && calc.isUnderHalfTarget) {
      showHalfLeaveUnder4hAlert(calc.actualWorkMinutes);
    } else if (calc.negativeClamped) {
      showToast('휴식 시간이 체류 시간을 초과하여 0분으로 저장되었습니다.', 'warn', 2500);
    } else if (calc.deductionExceeded) {
      showToast(`휴식 ${calc.minDeductionRule}분 초과로 ${calc.effectiveDeduction}분이 차감되었습니다.`, 'warn', 2400);
    } else {
      showToast('업무 시간이 저장되었습니다.');
    }
  }

  function handleLeaveChange() {
    if (!selectedDateKey) return;
    const leave = el.selectLeaveType.value;
    updateLeaveHelpText(leave);

    const saved = state.records[selectedDateKey] || {
      clockIn: '',
      clockOut: '',
      nextDay: false,
      breaks: [],
      others: [],
      pendingBreakStart: '',
      pendingOtherStart: '',
      leave: ''
    };

    // 현재 날짜의 업무 폼에 아직 '저장하기'를 누르지 않은 입력값도 손실 없이 함께 보존
    const existing = {
      clockIn: saved.clockIn || '',
      clockOut: saved.clockOut || '',
      nextDay: Boolean(saved.nextDay),
      breaks: Array.isArray(saved.breaks) ? JSON.parse(JSON.stringify(saved.breaks)) : [],
      others: Array.isArray(saved.others) ? JSON.parse(JSON.stringify(saved.others)) : [],
      pendingBreakStart: saved.pendingBreakStart || '',
      pendingOtherStart: saved.pendingOtherStart || '',
      leave: saved.leave || ''
    };

    if (draftDateKey === selectedDateKey) {
      const draftIn = normalizeClockIn(getTimeFieldValue(el.inputClockIn));
      const draftOut = getTimeFieldValue(el.inputClockOut);
      const draftNext = el.inputNextDay.checked;
      const pendingBreak = getPendingBreakEntry();
      const pendingOtherInterval = getPendingOtherIntervalEntry();
      const pendingOther = getPendingMinutes(el.inputOtherMinutes);
      const mergedBreaks = JSON.parse(JSON.stringify(draftBreaks));
      if (pendingBreak && !pendingBreak.invalid) {
        mergedBreaks.push(pendingBreak.entry);
      }
      const mergedOthers = JSON.parse(JSON.stringify(draftOthers));
      if (pendingOtherInterval && !pendingOtherInterval.invalid) {
        mergedOthers.push(pendingOtherInterval.entry);
      }
      if (pendingOther !== null) {
        mergedOthers.push(pendingOther);
      }
      const draftPendingStart =
        getTimeFieldValue(el.inputBreakStart) && !getTimeFieldValue(el.inputBreakEnd)
          ? getTimeFieldValue(el.inputBreakStart)
          : '';
      const draftPendingOtherStart =
        getTimeFieldValue(el.inputOtherStart) && !getTimeFieldValue(el.inputOtherEnd)
          ? getTimeFieldValue(el.inputOtherStart)
          : '';

      if (draftIn || draftOut || mergedBreaks.length > 0 || mergedOthers.length > 0 || draftPendingStart || draftPendingOtherStart) {
        existing.clockIn = draftIn;
        existing.clockOut = draftOut;
        existing.nextDay = draftNext;
        existing.breaks = mergedBreaks;
        existing.others = mergedOthers;
        existing.pendingBreakStart = draftPendingStart;
        existing.pendingOtherStart = draftPendingOtherStart;
      }
    }

    // 종일 휴가(연차·공가·특별 휴가) 선택 시에도 기존 출·퇴근 기록을 삭제하지 않고 보존
    // (드롭다운 이동 중 연차를 거쳐 반차로 선택하거나 실수로 연차를 눌렀을 때 기록 소실 방지)
    if (leave === '') {
      existing.leave = '';
      if (
        !existing.clockIn &&
        !existing.clockOut &&
        existing.breaks.length === 0 &&
        existing.others.length === 0 &&
        !existing.pendingBreakStart &&
        !existing.pendingOtherStart
      ) {
        delete state.records[selectedDateKey];
      } else {
        state.records[selectedDateKey] = existing;
      }
    } else {
      existing.leave = leave;
      state.records[selectedDateKey] = existing;
    }

    loadDraftFromRecord(selectedDateKey);
    state.dirtySinceBackup = (state.dirtySinceBackup || 0) + 1;
    saveState();
    renderAll();

    const updatedCalc = computeDayWork(state.records[selectedDateKey]);
    if (updatedCalc.isHalfLeave && updatedCalc.hasCompletedWork && updatedCalc.isUnderHalfTarget) {
      showHalfLeaveUnder4hAlert(updatedCalc.actualWorkMinutes);
    } else {
      showToast(leave ? `'${leave}'가 적용되었습니다.` : '휴가가 해제되었습니다.');
    }
  }

  function handleClearDay() {
    if (!selectedDateKey) return;
    if (!state.records[selectedDateKey]) {
      loadDraftFromRecord(selectedDateKey);
      renderWorkForm();
      return;
    }
    delete state.records[selectedDateKey];
    saveState();
    loadDraftFromRecord(selectedDateKey);
    renderAll();
    showToast('해당 날짜의 기록이 삭제되었습니다.');
  }

  // ---------- Backup / Export / Import ----------

  function downloadFile(content, filename, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function exportMonthCsv() {
    const prefix = `${viewYear}-${pad2(viewMonthIndex + 1)}-`;
    const daysInMonth = new Date(viewYear, viewMonthIndex + 1, 0).getDate();
    const workerLabel = state.workerName ? `${state.workerName} 프로` : '미입력';
    const mandatoryInfo = getEffectiveMandatoryInfo(viewYear, viewMonthIndex);

    const rows = [
      [
        'Worker',
        workerLabel,
        '조회 월',
        `${viewYear}-${pad2(viewMonthIndex + 1)}`,
        '유효 의무 근로 시간(h)',
        mandatoryInfo.effectiveHours,
        '기본 의무(h)',
        mandatoryInfo.baseHours,
        '휴가 차감(h)',
        mandatoryInfo.leaveDeductionHours
      ],
      [],
      ['날짜', '요일', '휴가', '출근', '퇴근', '휴식 내역', '적용 휴식(분)', '외근 및 기타(근무 시간 인정, 분)', '실제 업무 시간(분)', '실제 업무 시간']
    ];

    for (let d = 1; d <= daysInMonth; d++) {
      const key = `${prefix}${pad2(d)}`;
      const rec = state.records[key];
      if (!rec) continue;
      const calc = computeDayWork(rec);
      const dow = WEEKDAYS_KO[new Date(viewYear, viewMonthIndex, d).getDay()];
      const breakDetails = !calc.isFullLeave && Array.isArray(rec.breaks)
        ? rec.breaks.map(formatBreakEntryLabel).join(' / ')
        : '';
      rows.push([
        key,
        dow,
        rec.leave || '',
        !calc.isFullLeave && rec.clockIn ? normalizeClockIn(rec.clockIn) : '',
        !calc.isFullLeave && rec.clockOut ? (rec.nextDay ? `익일 ${rec.clockOut}` : rec.clockOut) : '',
        breakDetails,
        calc.effectiveDeduction,
        calc.otherSum,
        calc.totalMinutes,
        formatHoursMinutes(calc.totalMinutes)
      ]);
    }

    const csv = '\uFEFF' + rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\r\n');
    downloadFile(csv, `LetsGoHome_${viewYear}-${pad2(viewMonthIndex + 1)}.csv`, 'text/csv;charset=utf-8;');
    showToast('현재 월 CSV 파일이 다운로드되었습니다.');
  }

  function exportJsonBackup(silentToast = false) {
    const nowIso = new Date().toISOString();
    state.lastBackupAt = nowIso;
    state.dirtySinceBackup = 0;
    state.backupSnoozeUntil = null;
    saveState();
    renderBackupStatusUI();

    const payload = JSON.stringify(
      {
        app: "Let's go Home",
        version: APP_VERSION,
        exportedAt: nowIso,
        data: state
      },
      null,
      2
    );
    downloadFile(payload, `LetsGoHome_v${APP_VERSION}_backup_${today.key}.json`, 'application/json;charset=utf-8;');
    if (!silentToast) {
      showToast('전체 데이터 JSON 백업이 완료되었습니다.');
    }
  }

  function executeResetCurrentMonth() {
    const label = `${viewYear}년 ${viewMonthIndex + 1}월`;
    const prefix = `${viewYear}-${pad2(viewMonthIndex + 1)}-`;
    Object.keys(state.records).forEach((k) => {
      if (k.startsWith(prefix)) delete state.records[k];
    });
    saveState();
    if (selectedDateKey && selectedDateKey.startsWith(prefix)) {
      loadDraftFromRecord(selectedDateKey);
    }
    renderAll();
    closeModal('resetConfirmModal');
    closeModal('settingsModal');
    showToast(`${label} 기록이 초기화되었습니다.`);
  }

  function importJsonBackup(file) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        const imported = parsed.data || parsed;
        if (!imported || typeof imported.records !== 'object') {
          throw new Error('Invalid backup structure');
        }
        const records = JSON.parse(JSON.stringify(imported.records));
        migrateRecordsClockIn(records);

        state = {
          workerName: typeof imported.workerName === 'string' ? imported.workerName : '',
          theme: imported.theme && THEME_META[imported.theme] ? imported.theme : (state.theme || 'navy'),
          leaveCycleMode: imported.leaveCycleMode === 'jan-dec' ? 'jan-dec' : (state.leaveCycleMode || 'mar-feb'),
          updatedAt: new Date().toISOString(),
          lastCloudSyncAt: state.lastCloudSyncAt,
          pendingCloudUpload: Boolean(cloudState.user),
          lastBackupAt: typeof imported.lastBackupAt === 'string' ? imported.lastBackupAt : new Date().toISOString(),
          backupSnoozeUntil: null,
          dirtySinceBackup: 0,
          mandatoryHoursByMonth:
            imported.mandatoryHoursByMonth && typeof imported.mandatoryHoursByMonth === 'object'
              ? { ...imported.mandatoryHoursByMonth }
              : {},
          mandatoryManualByMonth:
            imported.mandatoryManualByMonth && typeof imported.mandatoryManualByMonth === 'object'
              ? { ...imported.mandatoryManualByMonth }
              : {},
          totalAnnualLeaveByYear:
            imported.totalAnnualLeaveByYear && typeof imported.totalAnnualLeaveByYear === 'object'
              ? { ...imported.totalAnnualLeaveByYear }
              : {},
          usedLeaveOffsetByCycle:
            imported.usedLeaveOffsetByCycle && typeof imported.usedLeaveOffsetByCycle === 'object'
              ? { ...imported.usedLeaveOffsetByCycle }
              : {},
          records
        };
        ensureMonthAutoMandatorySeeded(today.year, today.monthIndex, false);
        saveState();
        applyTheme(state.theme, false);
        if (selectedDateKey) loadDraftFromRecord(selectedDateKey);
        renderAll();
        closeModal('settingsModal');
        showToast('백업 데이터가 복원되었습니다.');
      } catch (err) {
        showToast("올바른 Let's go Home 백업 파일이 아닙니다.", 'warn', 2500);
      }
    };
    reader.readAsText(file);
  }

  // ---------- Modal Helpers ----------

  function openModal(id) {
    const node = document.getElementById(id);
    if (node) node.classList.remove('hidden');
  }

  function closeModal(id) {
    const node = document.getElementById(id);
    if (node) node.classList.add('hidden');
  }

  // ---------- Event Binding ----------

  function bindEvents() {
    // Worker name editable input
    el.workerNameInput.addEventListener('input', (e) => {
      state.workerName = e.target.value;
      saveState();
    });

    // Mandatory hours editable input (stores base = entered + current month's leave deductions)
    el.mandatoryHoursInput.addEventListener('input', (e) => {
      const raw = e.target.value.trim();
      if (raw === '') return;
      const val = Number(raw);
      if (Number.isFinite(val) && val >= 0) {
        const mk = toMonthKey(viewYear, viewMonthIndex);
        const leaveDeductHours = getMonthLeaveDeductionMinutes(viewYear, viewMonthIndex) / 60;
        const newBase = Math.max(1, Math.round(val + leaveDeductHours));
        state.mandatoryHoursByMonth[mk] = newBase;
        state.mandatoryManualByMonth[mk] = true;
        saveState();
        renderProfileBar();
        renderInfoCard();
      }
    });

    el.mandatoryHoursInput.addEventListener('blur', () => {
      renderProfileBar();
    });

    if (el.btnResetAutoMandatory) {
      el.btnResetAutoMandatory.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const mk = toMonthKey(viewYear, viewMonthIndex);
        delete state.mandatoryManualByMonth[mk];
        const autoHours = ensureMonthAutoMandatorySeeded(viewYear, viewMonthIndex, false);
        saveState();
        renderProfileBar();
        renderInfoCard();
        showToast(`자동 계산 의무 근로 시간(${autoHours}시간)으로 복원되었습니다.`);
      });
    }

    // Total annual leave editable input
    el.totalAnnualLeaveInput.addEventListener('input', (e) => {
      const raw = e.target.value.trim();
      if (raw === '') return;
      const val = Number(raw);
      if (Number.isFinite(val) && val >= 0) {
        const cycleYear = getLeaveCycleStartYear(viewYear, viewMonthIndex);
        state.totalAnnualLeaveByYear[String(cycleYear)] = Math.round(val * 10) / 10;
        saveState();
        renderInfoCard();
      }
    });

    el.totalAnnualLeaveInput.addEventListener('blur', () => {
      const cycleYear = getLeaveCycleStartYear(viewYear, viewMonthIndex);
      el.totalAnnualLeaveInput.value = getTotalAnnualLeave(cycleYear);
    });

    // Used annual leave editable input (v2.50: stores offset so future calendar leaves still auto-sync!)
    el.usedAnnualLeaveInput.addEventListener('input', (e) => {
      const raw = e.target.value.trim();
      if (raw === '') return;
      const val = Number(raw);
      if (Number.isFinite(val) && val >= 0) {
        const stats = computeAnnualLeaveStats(viewYear, viewMonthIndex);
        const cleanVal = Math.round(val * 10) / 10;
        const newOffset = Math.round((cleanVal - stats.calendarUsedDays) * 10) / 10;
        if (!state.usedLeaveOffsetByCycle) state.usedLeaveOffsetByCycle = {};
        if (newOffset === 0) {
          delete state.usedLeaveOffsetByCycle[stats.cycleKey];
        } else {
          state.usedLeaveOffsetByCycle[stats.cycleKey] = newOffset;
        }
        saveState();
        renderInfoCard();
      }
    });

    el.usedAnnualLeaveInput.addEventListener('blur', () => {
      const stats = computeAnnualLeaveStats(viewYear, viewMonthIndex);
      el.usedAnnualLeaveInput.value = stats.usedDays;
    });

    if (el.btnResetUsedLeaveOffset) {
      el.btnResetUsedLeaveOffset.addEventListener('click', () => {
        const stats = computeAnnualLeaveStats(viewYear, viewMonthIndex);
        if (state.usedLeaveOffsetByCycle) {
          delete state.usedLeaveOffsetByCycle[stats.cycleKey];
        }
        saveState();
        renderInfoCard();
        showToast('사용 연차 보정이 초기화되었습니다.');
      });
    }

    // Annual leave cycle mode toggle (3월~2월 vs 1월~12월)
    document.querySelectorAll('.leave-cycle-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextMode = btn.dataset.cycleMode === 'jan-dec' ? 'jan-dec' : 'mar-feb';
        if (state.leaveCycleMode === nextMode) return;
        state.leaveCycleMode = nextMode;
        saveState();
        renderInfoCard();
        showToast(
          nextMode === 'jan-dec'
            ? '연차 산정 기준이 [1월 ~ 12월]로 변경되었습니다.'
            : '연차 산정 기준이 [3월 ~ 다음해 2월]로 변경되었습니다.'
        );
      });
    });

    // Month navigation
    el.btnPrevMonth.addEventListener('click', () => {
      viewMonthIndex -= 1;
      if (viewMonthIndex < 0) {
        viewMonthIndex = 11;
        viewYear -= 1;
      }
      selectedDateKey = null;
      activeColumn = null;
      renderAll();
    });

    el.btnNextMonth.addEventListener('click', () => {
      viewMonthIndex += 1;
      if (viewMonthIndex > 11) {
        viewMonthIndex = 0;
        viewYear += 1;
      }
      selectedDateKey = null;
      activeColumn = null;
      renderAll();
    });

    const jumpToTodayMonth = () => {
      today = getTodayDate();
      viewYear = today.year;
      viewMonthIndex = today.monthIndex;
      selectedDateKey = null;
      activeColumn = null;
      ensureMonthAutoMandatorySeeded(today.year, today.monthIndex, true);
      renderAll();
    };
    el.btnGoToday.addEventListener('click', jumpToTodayMonth);
    el.btnCurrentMonthLabel.addEventListener('click', jumpToTodayMonth);
    el.btnJumpToTodayInfo.addEventListener('click', jumpToTodayMonth);

    // Date Action Panel close & mode columns
    el.btnCloseDatePanel.addEventListener('click', () => {
      selectedDateKey = null;
      activeColumn = null;
      renderCalendar();
      renderDateActionPanel();
      renderInfoCard();
    });

    el.btnColWork.addEventListener('click', () => {
      activeColumn = activeColumn === 'work' ? null : 'work';
      if (activeColumn === 'work' && selectedDateKey && draftDateKey !== selectedDateKey) {
        loadDraftFromRecord(selectedDateKey);
      }
      renderDateActionPanel();
    });

    el.btnColLeave.addEventListener('click', () => {
      activeColumn = activeColumn === 'leave' ? null : 'leave';
      renderDateActionPanel();
    });

    // Enlarged "현재" buttons (출근, 퇴근, 휴식 시작, 휴식 종료)
    document.querySelectorAll('.mini-now-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = document.getElementById(btn.dataset.target);
        if (!target) return;
        const now = new Date();
        const nowHHMM = `${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
        applyTimeValueToField(target, nowHHMM);
      });
    });

    // All Time Picker Triggers -> Open Intelligent Centered Time Modal
    const triggerBreakTouchNotice = () => {
      const now = Date.now();
      if (now - lastBreakFocusToastAt < 2200) return;
      lastBreakFocusToastAt = now;
      const rec = state.records[selectedDateKey] || {};
      if (isHalfDayLeave(rec.leave || '')) {
        showToast('반차일은 입력한 휴식 시간만 차감됩니다.', 'info', 2000);
      } else {
        showToast('9h 미만 최소 30분, 9h 이상 최소 60분 휴식이 적용됩니다.', 'info', 2000);
      }
    };

    [el.inputClockIn, el.inputClockOut, el.inputBreakStart, el.inputBreakEnd, el.inputOtherStart, el.inputOtherEnd].forEach((trigger) => {
      if (!trigger) return;
      trigger.addEventListener('click', () => {
        if (trigger === el.inputBreakStart || trigger === el.inputBreakEnd) {
          triggerBreakTouchNotice();
        }
        openTimePickerModal(trigger);
      });
    });

    // Central Time Picker Modal Events
    el.btnTpAm.addEventListener('click', () => {
      commitTimePickerTypedInputs();
      timePickerState.period = 'AM';
      renderTimePickerModal();
    });

    el.btnTpPm.addEventListener('click', () => {
      commitTimePickerTypedInputs();
      timePickerState.period = 'PM';
      renderTimePickerModal();
    });

    document.querySelectorAll('[data-tp-step]').forEach((btn) => {
      btn.addEventListener('click', () => {
        commitTimePickerTypedInputs();
        const kind = btn.dataset.tpStep;
        const delta = Number(btn.dataset.delta);
        if (kind === 'hour') {
          let nextH = timePickerState.hour12 + delta;
          if (nextH > 12) nextH = 1;
          if (nextH < 1) nextH = 12;
          timePickerState.hour12 = nextH;
          el.tpHourInput.value = pad2(timePickerState.hour12);
        } else {
          let nextM = timePickerState.minute + delta;
          if (nextM > 59) nextM = 0;
          if (nextM < 0) nextM = 59;
          timePickerState.minute = nextM;
          el.tpMinuteInput.value = pad2(timePickerState.minute);
        }
        renderTimePickerModal();
      });
    });

    el.tpHourInput.addEventListener('input', () => {
      const raw = el.tpHourInput.value.trim();
      if (raw === '') return;
      const h = Math.floor(Number(raw));
      if (!Number.isFinite(h)) return;
      if (h === 0) {
        timePickerState.period = 'AM';
        timePickerState.hour12 = 12;
      } else if (h >= 13 && h <= 23) {
        timePickerState.period = 'PM';
        timePickerState.hour12 = h - 12;
      } else if (h >= 1 && h <= 12) {
        timePickerState.hour12 = h;
      }
      renderTimePickerModal();
    });

    el.tpHourInput.addEventListener('blur', () => {
      commitTimePickerTypedInputs();
      el.tpHourInput.value = pad2(timePickerState.hour12);
      renderTimePickerModal();
    });

    el.tpMinuteInput.addEventListener('input', () => {
      const raw = el.tpMinuteInput.value.trim();
      if (raw === '') return;
      const m = Math.floor(Number(raw));
      if (Number.isFinite(m) && m >= 0 && m <= 59) {
        timePickerState.minute = m;
        renderTimePickerModal();
      }
    });

    el.tpMinuteInput.addEventListener('blur', () => {
      commitTimePickerTypedInputs();
      el.tpMinuteInput.value = pad2(timePickerState.minute);
      renderTimePickerModal();
    });

    document.querySelectorAll('.tp-quick-min').forEach((btn) => {
      btn.addEventListener('click', () => {
        commitTimePickerTypedInputs();
        timePickerState.minute = Number(btn.dataset.min) || 0;
        el.tpMinuteInput.value = pad2(timePickerState.minute);
        renderTimePickerModal();
      });
    });

    el.btnTpNow.addEventListener('click', () => {
      const now = new Date();
      setTimePickerFromHHMM(`${pad2(now.getHours())}:${pad2(now.getMinutes())}`);
      el.tpHourInput.value = pad2(timePickerState.hour12);
      el.tpMinuteInput.value = pad2(timePickerState.minute);
      renderTimePickerModal();
    });

    el.btnTpClear.addEventListener('click', () => {
      if (timePickerState.targetEl) {
        applyTimeValueToField(timePickerState.targetEl, '', { skipHalfAlert: true });
      }
      closeModal('timePickerModal');
    });

    const closeTimeModal = () => closeModal('timePickerModal');
    el.btnTpCancel.addEventListener('click', closeTimeModal);
    el.btnCloseTimeModal.addEventListener('click', closeTimeModal);

    el.btnTpSave.addEventListener('click', () => {
      commitTimePickerTypedInputs();
      const hhmm = getTimePickerHHMM();
      closeModal('timePickerModal');
      if (timePickerState.targetEl) {
        applyTimeValueToField(timePickerState.targetEl, hhmm);
      }
    });

    // Next-day toggle & Other minutes live preview + auto-save
    [el.inputNextDay, el.inputOtherMinutes].forEach((input) => {
      input.addEventListener('input', () => {
        renderWorkPreview();
        autoSaveWorkDraft();
      });
      input.addEventListener('change', () => {
        renderWorkPreview();
        autoSaveWorkDraft();
      });
    });

    // Add break interval / other interval & minute entries
    el.btnAddBreak.addEventListener('click', addBreakIntervalEntry);
    if (el.btnAddOtherInterval) {
      el.btnAddOtherInterval.addEventListener('click', addOtherIntervalEntry);
    }
    el.btnAddOther.addEventListener('click', () => addOtherEntry(el.inputOtherMinutes.value));
    el.inputOtherMinutes.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        addOtherEntry(el.inputOtherMinutes.value);
      }
    });

    document.querySelectorAll('.quick-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        const min = Number(chip.dataset.min);
        addOtherEntry(min);
      });
    });

    // Save & Clear buttons
    el.btnSaveWork.addEventListener('click', handleSaveWork);
    el.btnClearDay.addEventListener('click', handleClearDay);

    // Leave dropdown
    el.selectLeaveType.addEventListener('change', handleLeaveChange);

    // Install Modal
    el.btnInstallApp.addEventListener('click', () => {
      el.nativeInstallArea.classList.toggle('hidden', !deferredInstallPrompt);
      openModal('installModal');
    });

    el.btnTriggerNativeInstall.addEventListener('click', async () => {
      if (!deferredInstallPrompt) return;
      deferredInstallPrompt.prompt();
      const { outcome } = await deferredInstallPrompt.userChoice;
      deferredInstallPrompt = null;
      el.nativeInstallArea.classList.add('hidden');
      closeModal('installModal');
      if (outcome === 'accepted') {
        showToast("Let's go Home 앱 설치가 시작되었습니다!");
      }
    });

    // Theme Picker Modal
    el.btnOpenTheme.addEventListener('click', () => openModal('themeModal'));

    // App Usage Help Modal
    const setActiveHelpTab = (tabId) => {
      document.querySelectorAll('.help-tab-btn').forEach((btn) => {
        const isActive = btn.dataset.helpTab === tabId;
        btn.classList.toggle('active', isActive);
        btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
      });
      document.querySelectorAll('.help-tab-panel').forEach((panel) => {
        panel.classList.toggle('hidden', panel.dataset.helpPanel !== tabId);
      });
      if (el.helpModalBody) {
        el.helpModalBody.scrollTop = 0;
      }
    };

    if (el.btnOpenHelp) {
      el.btnOpenHelp.addEventListener('click', () => {
        setActiveHelpTab('basic');
        openModal('helpModal');
      });
    }

    document.querySelectorAll('.help-tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        setActiveHelpTab(btn.dataset.helpTab || 'basic');
      });
    });

    el.btnRefreshApp.addEventListener('click', async () => {
      el.btnRefreshApp.classList.add('is-spinning');
      try {
        if ('serviceWorker' in navigator) {
          const reg = await navigator.serviceWorker.getRegistration();
          if (reg) await reg.update();
        }
      } catch (err) {
        console.warn('SW update check skipped:', err);
      }
      window.location.reload();
    });

    el.btnScrollTop.addEventListener('click', () => {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });

    el.btnExitApp.addEventListener('click', () => openModal('exitModal'));
    el.btnConfirmExit.addEventListener('click', () => {
      autoSaveWorkDraft();
      saveState();
      closeModal('exitModal');
      el.exitedScreen.classList.remove('hidden');
      if (window.opener && !window.opener.closed) {
        try {
          window.close();
        } catch (err) {
          // Exited overlay already shown
        }
      }
    });
    el.btnReopenApp.addEventListener('click', () => {
      el.exitedScreen.classList.add('hidden');
    });

    const syncScrollTopState = () => {
      el.btnScrollTop.classList.toggle('is-scrolled', window.scrollY > 120);
    };
    window.addEventListener('scroll', syncScrollTopState, { passive: true });
    syncScrollTopState();

    document.querySelectorAll('.theme-option-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const chosen = btn.dataset.themeId;
        applyTheme(chosen, true);
        showToast(`'${THEME_META[chosen].label}' 테마가 적용되었습니다.`);
      });
    });

    // Settings / Backup Modal
    el.btnOpenSettings.addEventListener('click', () => {
      renderBackupStatusUI();
      openModal('settingsModal');
    });
    if (el.btnOpenCloudFromSettings) {
      el.btnOpenCloudFromSettings.addEventListener('click', () => {
        closeModal('settingsModal');
        renderCloudUI();
        openModal('cloudModal');
      });
    }

    if (el.btnOpenCloud) {
      el.btnOpenCloud.addEventListener('click', () => {
        renderCloudUI();
        openModal('cloudModal');
      });
    }

    if (el.btnSaveManualConfig) {
      el.btnSaveManualConfig.addEventListener('click', async () => {
        try {
          const parsed = parseFirebaseConfigInput(el.inputManualFirebaseConfig.value);
          window.LetsGoHomeCloud.saveManualConfig(parsed);
          el.inputManualFirebaseConfig.value = '';
          showToast('Firebase 설정이 저장되었습니다. 연결 중...');
          await initCloudIntegration();
        } catch (err) {
          showToast((err && err.message) || '설정 형식을 확인해 주세요.', 'warn', 2800);
        }
      });
    }

    if (el.btnResetManualConfigOut) {
      el.btnResetManualConfigOut.addEventListener('click', () => {
        window.LetsGoHomeCloud.clearManualConfig();
        cloudState.configured = window.LetsGoHomeCloud.isConfigured();
        cloudState.ready = false;
        renderCloudUI();
        showToast('임시 Firebase 설정이 초기화되었습니다.');
      });
    }

    if (el.btnGoogleSignIn) {
      el.btnGoogleSignIn.addEventListener('click', async () => {
        el.btnGoogleSignIn.disabled = true;
        try {
          await window.LetsGoHomeCloud.signInWithGoogle();
        } catch (err) {
          showToast((err && err.message) || '구글 로그인에 실패했습니다.', 'warn', 3200);
        } finally {
          el.btnGoogleSignIn.disabled = false;
        }
      });
    }

    if (el.btnGoogleSignOut) {
      el.btnGoogleSignOut.addEventListener('click', async () => {
        try {
          await window.LetsGoHomeCloud.signOut();
          cloudState.user = null;
          renderCloudUI();
          showToast('Google 로그아웃 되었습니다. 기기 기록은 유지됩니다.');
        } catch (err) {
          showToast('로그아웃 중 오류가 발생했습니다.', 'warn');
        }
      });
    }

    if (el.btnSyncNow) {
      el.btnSyncNow.addEventListener('click', () => flushCloudUpload(false));
    }

    if (el.btnPullCloud) {
      el.btnPullCloud.addEventListener('click', async () => {
        if (!cloudState.user || !window.LetsGoHomeCloud) return;
        cloudState.syncing = true;
        renderCloudUI();
        try {
          const cloudData = await window.LetsGoHomeCloud.fetchCloudState(cloudState.user.uid);
          if (!hasMeaningfulData(cloudData)) {
            showToast('클라우드에 저장된 백업 기록이 아직 없습니다.', 'warn');
          } else {
            applyCloudDataToLocal(cloudData);
            showToast('☁️ 클라우드의 최신 기록을 불러왔습니다.');
          }
        } catch (err) {
          showToast('클라우드 데이터를 불러오지 못했습니다.', 'warn');
        } finally {
          cloudState.syncing = false;
          renderCloudUI();
        }
      });
    }

    if (el.btnMergeSync) {
      el.btnMergeSync.addEventListener('click', async () => {
        const cloudData = cloudState.pendingConflictCloudData;
        if (!cloudData) return;
        const merged = mergeLocalAndCloud(state, cloudData);
        applyCloudDataToLocal(merged);
        cloudState.pendingConflictCloudData = null;
        closeModal('syncConflictModal');
        await flushCloudUpload(true);
        showToast('🔀 두 기기의 기록을 병합해 클라우드에 백업했습니다.');
      });
    }

    if (el.btnUseCloudSync) {
      el.btnUseCloudSync.addEventListener('click', () => {
        const cloudData = cloudState.pendingConflictCloudData;
        if (!cloudData) return;
        applyCloudDataToLocal(cloudData);
        cloudState.pendingConflictCloudData = null;
        closeModal('syncConflictModal');
        showToast('☁️ 클라우드 기록으로 복구했습니다.');
      });
    }

    if (el.btnUseLocalSync) {
      el.btnUseLocalSync.addEventListener('click', async () => {
        cloudState.pendingConflictCloudData = null;
        closeModal('syncConflictModal');
        await flushCloudUpload(false);
      });
    }

    window.addEventListener('online', () => {
      renderCloudUI();
      if (cloudState.user && state.pendingCloudUpload) {
        flushCloudUpload(true);
      }
    });
    window.addEventListener('offline', () => {
      renderCloudUI();
    });

    // 매월 1일 자정/앱 복귀 시 자동 의무 근로 시간 갱신 감지
    const checkMonthRollover = () => {
      const fresh = getTodayDate();
      const prevMk = toMonthKey(today.year, today.monthIndex);
      const freshMk = toMonthKey(fresh.year, fresh.monthIndex);
      today = fresh;
      if (freshMk !== prevMk) {
        ensureMonthAutoMandatorySeeded(fresh.year, fresh.monthIndex, true);
        if (viewYear === Number(prevMk.split('-')[0]) && viewMonthIndex === Number(prevMk.split('-')[1]) - 1) {
          viewYear = fresh.year;
          viewMonthIndex = fresh.monthIndex;
        }
        renderAll();
      }
    };
    window.addEventListener('pagehide', () => {
      autoSaveWorkDraft();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        autoSaveWorkDraft();
      } else if (document.visibilityState === 'visible') {
        checkMonthRollover();
      }
    });
    setInterval(checkMonthRollover, 60 * 1000);

    el.btnExportCsv.addEventListener('click', exportMonthCsv);
    el.btnExportJson.addEventListener('click', () => exportJsonBackup(false));

    el.btnQuickBackup.addEventListener('click', () => exportJsonBackup(false));
    el.btnSnoozeBackup.addEventListener('click', () => {
      const threeDaysLater = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString();
      state.backupSnoozeUntil = threeDaysLater;
      saveState();
      renderBackupReminderBanner();
      showToast('백업 알림을 3일간 숨겼습니다.');
    });

    el.inputImportJson.addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (file) importJsonBackup(file);
      e.target.value = '';
    });

    el.btnResetMonthData.addEventListener('click', () => {
      const label = `${viewYear}년 ${viewMonthIndex + 1}월`;
      const prefix = `${viewYear}-${pad2(viewMonthIndex + 1)}-`;
      const monthCount = Object.keys(state.records).filter((k) => k.startsWith(prefix)).length;
      if (monthCount === 0) {
        showToast(`${label}에 삭제할 기록이 없습니다.`, 'warn');
        return;
      }
      el.resetConfirmDesc.innerHTML =
        `${label} 기록 ${monthCount}건이 삭제됩니다.<br />삭제 전 JSON 백업 파일을 먼저 저장할까요?`;
      openModal('resetConfirmModal');
    });

    el.btnBackupAndReset.addEventListener('click', () => {
      exportJsonBackup(true);
      executeResetCurrentMonth();
      showToast('백업 파일 저장 후 현재 월 기록이 초기화되었습니다.', 'info', 2500);
    });

    el.btnResetWithoutBackup.addEventListener('click', () => {
      executeResetCurrentMonth();
    });

    // Modal close buttons & backdrop click
    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
    });
    [
      el.installModal,
      el.themeModal,
      el.helpModal,
      el.settingsModal,
      el.exitModal,
      el.resetConfirmModal,
      el.cloudModal,
      el.syncConflictModal,
      el.timePickerModal,
      el.workAlertModal
    ].forEach((backdrop) => {
      if (!backdrop) return;
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) backdrop.classList.add('hidden');
      });
    });

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (el.timePickerModal && !el.timePickerModal.classList.contains('hidden')) {
          closeModal('timePickerModal');
        } else if (el.helpModal && !el.helpModal.classList.contains('hidden')) {
          closeModal('helpModal');
        }
      }
    });

    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferredInstallPrompt = e;
      el.nativeInstallArea.classList.remove('hidden');
    });

    window.addEventListener('appinstalled', () => {
      deferredInstallPrompt = null;
      showToast("Let's go Home 앱이 성공적으로 설치되었습니다!");
    });
  }

  // ---------- Service Worker Registration ----------

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    if (location.protocol !== 'https:' && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') {
      return;
    }
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch((err) => {
        console.warn('ServiceWorker registration failed:', err);
      });
    });
  }

  // ---------- Init ----------

  ensureMonthAutoMandatorySeeded(today.year, today.monthIndex, true);
  if (initialLoad.migrated) {
    saveState({ skipCloud: false, touchUpdatedAt: true });
  }
  applyTheme(state.theme, false);
  bindEvents();
  renderAll();
  requestPersistentStorage();
  initCloudIntegration();
  registerServiceWorker();
})();
