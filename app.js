(() => {
  'use strict';

  const STORAGE_KEY = 'letsGoHome_v1_data';
  const STANDARD_DAY_MINUTES = 480; // 8시간
  const MIN_BREAK_MINUTES = 30;
  const DEFAULT_MANDATORY_HOURS = 160;
  const DEFAULT_ANNUAL_LEAVE = 15;

  const LEAVE_CREDIT_MINUTES = {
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

  // ---------- Pure Utility & Calculation Functions ----------

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function toDateKey(year, monthIndex, day) {
    return `${year}-${pad2(monthIndex + 1)}-${pad2(day)}`;
  }

  function toMonthKey(year, monthIndex) {
    return `${year}-${pad2(monthIndex + 1)}`;
  }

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
    return h * 60 + m;
  }

  function minutesToHHMM(totalMinutes) {
    const normalized = ((totalMinutes % 1440) + 1440) % 1440;
    const h = Math.floor(normalized / 60);
    const m = normalized % 60;
    return `${pad2(h)}:${pad2(m)}`;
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

  function isFullDayLeave(leave) {
    return leave === '연차' || leave === '공가' || leave === '특별 휴가';
  }

  function isSpecialLeave(leave) {
    return leave === '특별 휴가';
  }

  function isHalfDayLeave(leave) {
    return leave === '오전 반차' || leave === '오후 반차';
  }

  /**
   * Computes a single day's work statistics from a record object.
   * Formula: (clockOut - clockIn) - (effectiveBreak + otherSum)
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
        leave: '',
        leaveMinutes: 0,
        actualWorkMinutes: 0,
        totalMinutes: 0,
        rawBreakSum: 0,
        effectiveBreak: 0,
        breakAutoAdjusted: false,
        otherSum: 0,
        expectedClockOut: null,
        invalidTimeOrder: false,
        negativeClamped: false
      };
    }

    const leave = record.leave || '';
    const leaveMinutes = LEAVE_CREDIT_MINUTES[leave] || 0;
    const rawBreakSum = sumNumbers(record.breaks);
    const otherSum = sumNumbers(record.others);
    const clockInMin = parseTimeToMinutes(record.clockIn);
    const clockOutMin = parseTimeToMinutes(record.clockOut);

    if (isSpecialLeave(leave)) {
      return {
        hasRecord: true,
        hasCompletedWork: false, // 의무 근로 시간 / 총 업무 수행 시간 / 일 평균 / 8h 누적에서 제외
        inProgress: false,
        isFullLeave: true,
        isSpecialLeave: true,
        isHalfLeave: false,
        leave,
        leaveMinutes: 0,
        actualWorkMinutes: 0,
        totalMinutes: 0,
        rawBreakSum: 0,
        effectiveBreak: 0,
        breakAutoAdjusted: false,
        otherSum: 0,
        expectedClockOut: null,
        invalidTimeOrder: false,
        negativeClamped: false
      };
    }

    if (isFullDayLeave(leave)) {
      return {
        hasRecord: true,
        hasCompletedWork: true,
        inProgress: false,
        isFullLeave: true,
        isSpecialLeave: false,
        isHalfLeave: false,
        leave,
        leaveMinutes: 480,
        actualWorkMinutes: 0,
        totalMinutes: 480,
        rawBreakSum: 0,
        effectiveBreak: 0,
        breakAutoAdjusted: false,
        otherSum: 0,
        expectedClockOut: null,
        invalidTimeOrder: false,
        negativeClamped: false
      };
    }

    const halfLeave = isHalfDayLeave(leave);

    // Both clockIn and clockOut provided
    if (clockInMin !== null && clockOutMin !== null) {
      let adjustedOut = clockOutMin;
      let invalidTimeOrder = false;

      if (record.nextDay) {
        adjustedOut += 1440;
      } else if (clockOutMin < clockInMin) {
        invalidTimeOrder = true;
      }

      const effectiveBreak = Math.max(MIN_BREAK_MINUTES, rawBreakSum);
      const breakAutoAdjusted = rawBreakSum < MIN_BREAK_MINUTES;

      if (invalidTimeOrder) {
        return {
          hasRecord: true,
          hasCompletedWork: halfLeave,
          inProgress: false,
          isFullLeave: false,
          isHalfLeave: halfLeave,
          leave,
          leaveMinutes,
          actualWorkMinutes: 0,
          totalMinutes: leaveMinutes,
          rawBreakSum,
          effectiveBreak,
          breakAutoAdjusted,
          otherSum,
          expectedClockOut: null,
          invalidTimeOrder: true,
          negativeClamped: false
        };
      }

      const span = adjustedOut - clockInMin;
      const rawActual = span - (effectiveBreak + otherSum);
      const negativeClamped = rawActual < 0;
      const actualWorkMinutes = Math.max(0, rawActual);
      const totalMinutes = leaveMinutes + actualWorkMinutes;

      return {
        hasRecord: true,
        hasCompletedWork: true,
        inProgress: false,
        isFullLeave: false,
        isHalfLeave: halfLeave,
        leave,
        leaveMinutes,
        actualWorkMinutes,
        totalMinutes,
        rawBreakSum,
        effectiveBreak,
        breakAutoAdjusted,
        otherSum,
        expectedClockOut: null,
        invalidTimeOrder: false,
        negativeClamped
      };
    }

    // Only clockIn entered -> in progress, calculate expected clock-out for 8h target
    if (clockInMin !== null) {
      const effectiveBreak = Math.max(MIN_BREAK_MINUTES, rawBreakSum);
      const breakAutoAdjusted = rawBreakSum > 0 && rawBreakSum < MIN_BREAK_MINUTES;
      const neededWork = Math.max(0, STANDARD_DAY_MINUTES - leaveMinutes);
      const expectedTotal = clockInMin + neededWork + effectiveBreak + otherSum;
      const isNextDayExpected = expectedTotal >= 1440;
      const expectedClockOut = (isNextDayExpected ? '익일 ' : '') + minutesToHHMM(expectedTotal);

      return {
        hasRecord: true,
        hasCompletedWork: halfLeave,
        inProgress: true,
        isFullLeave: false,
        isHalfLeave: halfLeave,
        leave,
        leaveMinutes,
        actualWorkMinutes: 0,
        totalMinutes: leaveMinutes,
        rawBreakSum,
        effectiveBreak: rawBreakSum === 0 ? MIN_BREAK_MINUTES : effectiveBreak,
        breakAutoAdjusted,
        otherSum,
        expectedClockOut,
        invalidTimeOrder: false,
        negativeClamped: false
      };
    }

    // Only half-leave (no clockIn/Out yet)
    if (halfLeave) {
      return {
        hasRecord: true,
        hasCompletedWork: true,
        inProgress: false,
        isFullLeave: false,
        isHalfLeave: true,
        leave,
        leaveMinutes: 240,
        actualWorkMinutes: 0,
        totalMinutes: 240,
        rawBreakSum,
        effectiveBreak: rawBreakSum > 0 ? Math.max(MIN_BREAK_MINUTES, rawBreakSum) : 0,
        breakAutoAdjusted: rawBreakSum > 0 && rawBreakSum < MIN_BREAK_MINUTES,
        otherSum,
        expectedClockOut: null,
        invalidTimeOrder: false,
        negativeClamped: false
      };
    }

    // Only breaks/others entered without clockIn/Out
    if (rawBreakSum > 0 || otherSum > 0) {
      const effectiveBreak = rawBreakSum > 0 ? Math.max(MIN_BREAK_MINUTES, rawBreakSum) : 0;
      return {
        hasRecord: true,
        hasCompletedWork: false,
        inProgress: false,
        isFullLeave: false,
        isHalfLeave: false,
        leave: '',
        leaveMinutes: 0,
        actualWorkMinutes: 0,
        totalMinutes: 0,
        rawBreakSum,
        effectiveBreak,
        breakAutoAdjusted: rawBreakSum > 0 && rawBreakSum < MIN_BREAK_MINUTES,
        otherSum,
        expectedClockOut: null,
        invalidTimeOrder: false,
        negativeClamped: false
      };
    }

    return {
      hasRecord: false,
      hasCompletedWork: false,
      inProgress: false,
      isFullLeave: false,
      isHalfLeave: false,
      leave: '',
      leaveMinutes: 0,
      actualWorkMinutes: 0,
      totalMinutes: 0,
      rawBreakSum: 0,
      effectiveBreak: 0,
      breakAutoAdjusted: false,
      otherSum: 0,
      expectedClockOut: null,
      invalidTimeOrder: false,
      negativeClamped: false
    };
  }

  // ---------- Application State ----------

  const today = getTodayDate();
  let viewYear = today.year;
  let viewMonthIndex = today.monthIndex;
  let selectedDateKey = null; // null when no date selected -> hides 업무/휴가 panel
  let activeColumn = null;    // null | 'work' | 'leave'

  // Working draft lists for the currently opened date's work form
  let draftBreaks = [];
  let draftOthers = [];
  let lastBreakFocusToastAt = 0;

  let deferredInstallPrompt = null;

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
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
          totalAnnualLeaveByYear:
            parsed.totalAnnualLeaveByYear && typeof parsed.totalAnnualLeaveByYear === 'object'
              ? parsed.totalAnnualLeaveByYear
              : {},
          records:
            parsed.records && typeof parsed.records === 'object' ? parsed.records : {}
        };
      }
    } catch (err) {
      console.error('Failed to load state:', err);
    }
    return {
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
      totalAnnualLeaveByYear: {},
      records: {}
    };
  }

  let state = loadState();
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

  function getMandatoryHours(year, monthIndex) {
    const mk = toMonthKey(year, monthIndex);
    const val = state.mandatoryHoursByMonth[mk];
    return typeof val === 'number' && val > 0 ? val : DEFAULT_MANDATORY_HOURS;
  }

  function getLeaveCycleStartYear(year, monthIndex) {
    if (state.leaveCycleMode === 'jan-dec') {
      return year;
    }
    // 기본: 올해 3월(monthIndex 2) ~ 다음해 2월(monthIndex 1)
    return monthIndex >= 2 ? year : year - 1;
  }

  function getTotalAnnualLeave(cycleStartYear) {
    const yk = String(cycleStartYear);
    const val = state.totalAnnualLeaveByYear[yk];
    return typeof val === 'number' && val >= 0 ? val : DEFAULT_ANNUAL_LEAVE;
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
    let usedDays = 0;

    Object.keys(state.records).forEach((dateKey) => {
      if (dateKey < startKey || dateKey > endKey) return;
      const rec = state.records[dateKey];
      if (!rec || !rec.leave) return;
      usedDays += LEAVE_DEDUCTION_DAYS[rec.leave] || 0;
    });

    const totalDays = getTotalAnnualLeave(startYear);
    const roundedUsed = Math.round(usedDays * 10) / 10;
    const remainingDays = Math.round((totalDays - roundedUsed) * 10) / 10;

    return {
      mode,
      startYear,
      endYear,
      periodLabel,
      totalDays,
      usedDays: roundedUsed,
      remainingDays
    };
  }

  function computeMonthStats(year, monthIndex) {
    const prefix = `${year}-${pad2(monthIndex + 1)}-`;
    let totalMinutes = 0;
    let workDays = 0;

    Object.keys(state.records).forEach((dateKey) => {
      if (!dateKey.startsWith(prefix)) return;
      const calc = computeDayWork(state.records[dateKey]);
      if (calc.hasCompletedWork) {
        totalMinutes += calc.totalMinutes;
        workDays += 1;
      }
    });

    const mandatoryHours = getMandatoryHours(year, monthIndex);
    const mandatoryMinutes = mandatoryHours * 60;
    const avgMinutes = workDays > 0 ? Math.round(totalMinutes / workDays) : 0;
    const remainingMinutes = mandatoryMinutes - totalMinutes;
    const overUnderMinutes = totalMinutes - workDays * STANDARD_DAY_MINUTES;

    return {
      mandatoryHours,
      mandatoryMinutes,
      totalMinutes,
      workDays,
      avgMinutes,
      remainingMinutes,
      overUnderMinutes
    };
  }

  // ---------- DOM Elements ----------

  const el = {
    workerNameInput: document.getElementById('workerNameInput'),
    mandatoryHoursInput: document.getElementById('mandatoryHoursInput'),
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
    inputBreakMinutes: document.getElementById('inputBreakMinutes'),
    btnAddBreak: document.getElementById('btnAddBreak'),
    breakSumLive: document.getElementById('breakSumLive'),
    breakEntryList: document.getElementById('breakEntryList'),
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
    statUsedLeave: document.getElementById('statUsedLeave'),
    statRemainingLeave: document.getElementById('statRemainingLeave'),
    statRemainingLeaveBox: document.getElementById('statRemainingLeaveBox'),

    dailyDateNum: document.getElementById('dailyDateNum'),
    dailyDayWeek: document.getElementById('dailyDayWeek'),
    todayHighlightCard: document.querySelector('.today-highlight-card'),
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

    btnInstallApp: document.getElementById('btnInstallApp'),
    installModal: document.getElementById('installModal'),
    nativeInstallArea: document.getElementById('nativeInstallArea'),
    btnTriggerNativeInstall: document.getElementById('btnTriggerNativeInstall'),

    btnOpenSettings: document.getElementById('btnOpenSettings'),
    btnOpenTheme: document.getElementById('btnOpenTheme'),
    btnRefreshApp: document.getElementById('btnRefreshApp'),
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

    // v2.00 Cloud Elements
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

  // ---------- Theme Mode ----------

  function applyTheme(themeId, persist = true) {
    const validId = THEME_META[themeId] ? themeId : 'navy';
    const mode = THEME_META[validId].mode;
    const schemeValue = mode === 'light' ? 'only light' : 'dark';

    document.documentElement.dataset.theme = validId;
    document.documentElement.dataset.colorMode = mode;
    document.documentElement.style.colorScheme = schemeValue;

    const metaColorScheme = document.querySelector('meta[name="color-scheme"]');
    if (metaColorScheme) {
      metaColorScheme.setAttribute('content', schemeValue);
    }
    const metaSupportedScheme = document.querySelector('meta[name="supported-color-schemes"]');
    if (metaSupportedScheme) {
      metaSupportedScheme.setAttribute('content', schemeValue);
    }

    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', THEME_META[validId].themeColor);
    }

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

    // Cloud auto-backup active -> no need to nag with local manual backup banner
    if (cloudState.user && cloudState.ready) {
      el.backupReminderBanner.classList.add('hidden');
      return;
    }

    const recordCount = Object.keys(state.records).length;
    if (recordCount === 0) {
      el.backupReminderBanner.classList.add('hidden');
      return;
    }

    // Check snooze window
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

  // ---------- v2.00 Cloud Auto-Backup & Sync Engine ----------

  function buildCloudPayload() {
    return {
      workerName: state.workerName || '',
      theme: state.theme || 'navy',
      leaveCycleMode: state.leaveCycleMode === 'jan-dec' ? 'jan-dec' : 'mar-feb',
      updatedAt: state.updatedAt || new Date().toISOString(),
      mandatoryHoursByMonth: state.mandatoryHoursByMonth || {},
      totalAnnualLeaveByYear: state.totalAnnualLeaveByYear || {},
      records: state.records || {}
    };
  }

  function hasMeaningfulData(dataObj) {
    if (!dataObj || typeof dataObj !== 'object') return false;
    const recCount = dataObj.records ? Object.keys(dataObj.records).length : 0;
    const hasWorker = Boolean(dataObj.workerName && dataObj.workerName.trim());
    const hasMandatory = dataObj.mandatoryHoursByMonth && Object.keys(dataObj.mandatoryHoursByMonth).length > 0;
    const hasLeave = dataObj.totalAnnualLeaveByYear && Object.keys(dataObj.totalAnnualLeaveByYear).length > 0;
    return recCount > 0 || hasWorker || hasMandatory || hasLeave;
  }

  function applyCloudDataToLocal(cloudData) {
    if (!cloudData || typeof cloudData !== 'object') return;
    state = {
      workerName: typeof cloudData.workerName === 'string' ? cloudData.workerName : '',
      theme: cloudData.theme && THEME_META[cloudData.theme] ? cloudData.theme : (state.theme || 'navy'),
      leaveCycleMode: cloudData.leaveCycleMode === 'jan-dec' ? 'jan-dec' : 'mar-feb',
      updatedAt: typeof cloudData.updatedAt === 'string' ? cloudData.updatedAt : new Date().toISOString(),
      lastCloudSyncAt: new Date().toISOString(),
      pendingCloudUpload: false,
      lastBackupAt: new Date().toISOString(),
      backupSnoozeUntil: null,
      dirtySinceBackup: 0,
      mandatoryHoursByMonth:
        cloudData.mandatoryHoursByMonth && typeof cloudData.mandatoryHoursByMonth === 'object'
          ? { ...cloudData.mandatoryHoursByMonth }
          : {},
      totalAnnualLeaveByYear:
        cloudData.totalAnnualLeaveByYear && typeof cloudData.totalAnnualLeaveByYear === 'object'
          ? { ...cloudData.totalAnnualLeaveByYear }
          : {},
      records:
        cloudData.records && typeof cloudData.records === 'object'
          ? JSON.parse(JSON.stringify(cloudData.records))
          : {}
    };
    saveState({ skipCloud: true, touchUpdatedAt: false });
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

    const mergedMandatory = preferLocal
      ? { ...(cloudData.mandatoryHoursByMonth || {}), ...(localData.mandatoryHoursByMonth || {}) }
      : { ...(localData.mandatoryHoursByMonth || {}), ...(cloudData.mandatoryHoursByMonth || {}) };

    const mergedLeave = preferLocal
      ? { ...(cloudData.totalAnnualLeaveByYear || {}), ...(localData.totalAnnualLeaveByYear || {}) }
      : { ...(localData.totalAnnualLeaveByYear || {}), ...(cloudData.totalAnnualLeaveByYear || {}) };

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
      totalAnnualLeaveByYear: mergedLeave,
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

    // Modal views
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
        // New device or cleared browser storage -> Auto restore 100%!
        applyCloudDataToLocal(cloudData);
        showToast('☁️ 클라우드에서 근무·연차 기록을 자동 복구했습니다!', 'info', 2500);
      } else if (!cloudHas && localHas) {
        // First cloud backup of existing local data
        await flushCloudUpload(true);
        showToast('☁️ 현재 기기의 기록을 클라우드에 첫 자동 백업했습니다!', 'info', 2500);
      } else if (cloudHas && localHas) {
        const sameTimestamp = Boolean(cloudData.updatedAt && state.updatedAt && cloudData.updatedAt === state.updatedAt);
        if (sameTimestamp) {
          state.lastCloudSyncAt = new Date().toISOString();
          state.pendingCloudUpload = false;
          saveState({ skipCloud: true, touchUpdatedAt: false });
        } else if (!state.pendingCloudUpload && cloudData.updatedAt && (!state.updatedAt || cloudData.updatedAt > state.updatedAt)) {
          // Cloud is cleanly newer with no unsynced local edits -> auto update
          applyCloudDataToLocal(cloudData);
          showToast('☁️ 다른 기기에서 수정된 최신 기록을 불러왔습니다.');
        } else if (state.pendingCloudUpload && (!cloudData.updatedAt || (state.updatedAt && state.updatedAt > cloudData.updatedAt))) {
          // Local was edited offline and is newer -> push
          await flushCloudUpload(true);
          showToast('☁️ 오프라인 변경 사항을 클라우드에 동기화했습니다.');
        } else {
          // Both sides diverged -> let user safely merge or choose
          openSyncConflictModal(cloudData);
        }
      } else {
        // Both empty -> ready for future auto-backups
        state.lastCloudSyncAt = new Date().toISOString();
        state.pendingCloudUpload = false;
        saveState({ skipCloud: true, touchUpdatedAt: false });
      }

      // Subscribe to real-time updates from other devices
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
    if (!trimmed) {
      throw new Error('Firebase 설정 내용을 붙여넣어 주세요.');
    }
    // Extract object literal between first { and last }
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start === -1 || end === -1 || end <= start) {
      throw new Error('중괄호 { ... } 형태의 firebaseConfig 내용을 붙여넣어 주세요.');
    }
    const objBody = trimmed.slice(start, end + 1);
    try {
      return JSON.parse(objBody);
    } catch {
      // Allow JS object literal with unquoted keys / single quotes copied directly from Firebase Console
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

  // ---------- Toast Notification (Exact 2000ms) ----------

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
    el.mandatoryHoursInput.value = getMandatoryHours(viewYear, viewMonthIndex);
  }

  function renderCalendar() {
    el.btnCurrentMonthLabel.textContent = `${viewYear}년 ${viewMonthIndex + 1}월`;
    el.calendarGrid.innerHTML = '';

    const firstDayOfWeek = new Date(viewYear, viewMonthIndex, 1).getDay();
    const daysInMonth = new Date(viewYear, viewMonthIndex + 1, 0).getDate();

    for (let i = 0; i < firstDayOfWeek; i++) {
      const emptyCell = document.createElement('div');
      emptyCell.className = 'day-cell empty';
      el.calendarGrid.appendChild(emptyCell);
    }

    for (let day = 1; day <= daysInMonth; day++) {
      const dateKey = toDateKey(viewYear, viewMonthIndex, day);
      const dayOfWeek = (firstDayOfWeek + day - 1) % 7;
      const record = state.records[dateKey];
      const calc = computeDayWork(record);

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'day-cell';
      btn.dataset.date = dateKey;
      btn.setAttribute('aria-label', `${viewYear}년 ${viewMonthIndex + 1}월 ${day}일`);

      if (dayOfWeek === 0) btn.classList.add('is-sun');
      if (dayOfWeek === 6) btn.classList.add('is-sat');
      if (dateKey === today.key) btn.classList.add('day-today');
      if (dateKey === selectedDateKey) btn.classList.add('day-selected');

      // Date Color Rules:
      // 연차/공가 -> Purple
      // > 8h -> Green, == 8h -> Blue, < 8h -> Red
      if (calc.isFullLeave) {
        btn.classList.add('day-leave');
      } else if (calc.hasCompletedWork) {
        if (calc.totalMinutes > STANDARD_DAY_MINUTES) {
          btn.classList.add('day-over');
        } else if (calc.totalMinutes === STANDARD_DAY_MINUTES) {
          btn.classList.add('day-exact');
        } else {
          btn.classList.add('day-under');
        }
      } else if (calc.inProgress) {
        btn.classList.add('day-working');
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
      el.selectedDateBadge.textContent = `${calc.leave} · 8시간`;
    } else if (calc.hasCompletedWork) {
      el.selectedDateBadge.textContent = formatHoursMinutes(calc.totalMinutes);
    } else if (calc.inProgress) {
      el.selectedDateBadge.textContent = `근무 중 (${record.clockIn}~)`;
    } else {
      el.selectedDateBadge.textContent = '미입력';
    }

    // Column summaries
    if (record && (record.clockIn || record.clockOut)) {
      const outLabel = record.clockOut
        ? (record.nextDay ? `익일 ${record.clockOut}` : record.clockOut)
        : '근무 중';
      el.workColSub.textContent = `${record.clockIn || '--:--'} ~ ${outLabel}`;
    } else {
      el.workColSub.textContent = '출근·휴식·퇴근·기타 입력';
    }

    el.leaveColSub.textContent = calc.leave ? `${calc.leave} 적용 중` : '연차·반차·공가 선택';

    // Active column state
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
    const rec = state.records[dateKey] || {};
    el.inputClockIn.value = rec.clockIn || '';
    el.inputClockOut.value = rec.clockOut || '';
    el.inputNextDay.checked = Boolean(rec.nextDay);
    el.inputBreakMinutes.value = '';
    el.inputOtherMinutes.value = '';
    draftBreaks = Array.isArray(rec.breaks) ? [...rec.breaks] : [];
    draftOthers = Array.isArray(rec.others) ? [...rec.others] : [];
  }

  function renderWorkForm() {
    const rec = state.records[selectedDateKey] || {};
    const leave = rec.leave || '';

    const fullLeave = isFullDayLeave(leave);
    const halfLeave = isHalfDayLeave(leave);

    el.workFullLeaveNotice.classList.toggle('hidden', !fullLeave);
    if (isSpecialLeave(leave)) {
      el.workFullLeaveNotice.innerHTML =
        '특별 휴가(연차·의무근로 미포함)가 적용된 날짜입니다. 실근무를 입력하려면 <strong>휴가</strong>에서 \'없음\'으로 변경해 주세요.';
    } else {
      el.workFullLeaveNotice.innerHTML =
        '연차/공가(8시간 인정)가 적용된 날짜입니다. 실근무를 입력하려면 <strong>휴가</strong>에서 \'없음\' 또는 \'반차\'로 변경해 주세요.';
    }
    el.workHalfLeaveNotice.classList.toggle('hidden', !halfLeave);
    if (halfLeave) {
      el.halfLeaveNoticeText.textContent =
        `${leave}(4시간 인정) 적용 중 — 아래에 당일 실근무 시간을 함께 입력하면 자동 합산됩니다.`;
    }
    el.workFormFields.classList.toggle('disabled-fields', fullLeave);

    renderEntryChips();
    renderWorkPreview();
  }

  function renderEntryChips() {
    const breakSum = sumNumbers(draftBreaks);
    const otherSum = sumNumbers(draftOthers);

    if (breakSum > 0 && breakSum < MIN_BREAK_MINUTES) {
      el.breakSumLive.textContent = `합계 ${breakSum}분 (저장 시 30분 자동 변경)`;
    } else {
      el.breakSumLive.textContent = `합계 ${breakSum}분`;
    }
    el.otherSumLive.textContent = `합계 ${otherSum}분`;

    el.breakEntryList.innerHTML = '';
    draftBreaks.forEach((min, idx) => {
      const chip = document.createElement('span');
      chip.className = 'entry-chip';
      chip.innerHTML = `<span>${min}분</span>`;
      const rm = document.createElement('button');
      rm.type = 'button';
      rm.setAttribute('aria-label', `휴식 ${min}분 삭제`);
      rm.textContent = '×';
      rm.addEventListener('click', () => {
        draftBreaks.splice(idx, 1);
        renderEntryChips();
        renderWorkPreview();
      });
      chip.appendChild(rm);
      el.breakEntryList.appendChild(chip);
    });

    el.otherEntryList.innerHTML = '';
    draftOthers.forEach((min, idx) => {
      const chip = document.createElement('span');
      chip.className = 'entry-chip other-chip';
      chip.innerHTML = `<span>${min}분</span>`;
      const rm = document.createElement('button');
      rm.type = 'button';
      rm.setAttribute('aria-label', `기타 ${min}분 삭제`);
      rm.textContent = '×';
      rm.addEventListener('click', () => {
        draftOthers.splice(idx, 1);
        renderEntryChips();
        renderWorkPreview();
      });
      chip.appendChild(rm);
      el.otherEntryList.appendChild(chip);
    });
  }

  function getPendingMinutes(inputEl) {
    const raw = inputEl.value.trim();
    if (raw === '') return null;
    const val = Math.floor(Number(raw));
    if (!Number.isFinite(val) || val <= 0) return null;
    return val;
  }

  function renderWorkPreview() {
    const rec = state.records[selectedDateKey] || {};
    const pendingBreak = getPendingMinutes(el.inputBreakMinutes);
    const pendingOther = getPendingMinutes(el.inputOtherMinutes);
    const previewRecord = {
      clockIn: el.inputClockIn.value,
      clockOut: el.inputClockOut.value,
      nextDay: el.inputNextDay.checked,
      breaks: pendingBreak ? [...draftBreaks, pendingBreak] : [...draftBreaks],
      others: pendingOther ? [...draftOthers, pendingOther] : [...draftOthers],
      leave: rec.leave || ''
    };

    const calc = computeDayWork(previewRecord);

    if (calc.invalidTimeOrder) {
      el.workPreviewBox.classList.remove('hidden');
      el.workPreviewText.textContent =
        '⚠ 퇴근 시간이 출근 시간보다 빠릅니다. 자정 이후 퇴근이면 "익일 퇴근"을 체크하세요.';
      return;
    }

    if (previewRecord.clockIn && previewRecord.clockOut) {
      el.workPreviewBox.classList.remove('hidden');
      const leavePart = calc.isHalfLeave
        ? `${calc.leave} 4시간 + 실근무 ${formatHoursMinutes(calc.actualWorkMinutes)} = `
        : '예상 실제 업무 시간: ';
      const breakNote = calc.breakAutoAdjusted ? ' (휴식 30분 자동 적용)' : '';
      el.workPreviewText.textContent =
        `${leavePart}${formatHoursMinutes(calc.totalMinutes)}${breakNote}`;
      return;
    }

    if (calc.inProgress && calc.expectedClockOut) {
      el.workPreviewBox.classList.remove('hidden');
      el.workPreviewText.textContent =
        `🏠 8시간 기준 예상 퇴근 시각: ${calc.expectedClockOut} (휴식 ${calc.effectiveBreak}분 + 기타 ${calc.otherSum}분 반영)`;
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
      el.leaveHelpText.textContent =
        '특별 휴가(근속·난임·가족돌봄 등) 선택됨 — 연차 사용과 월 의무·총 업무 시간에 포함되지 않습니다.';
    } else if (leave === '연차' || leave === '공가') {
      el.leaveHelpText.textContent =
        leave === '공가'
          ? '공가 선택됨 — 하루 8시간 업무로 인정되며 연차에서는 차감되지 않습니다.'
          : '연차 선택됨 — 하루 8시간 업무로 인정되며 연차 1일이 차감됩니다.';
    } else if (leave === '오전 반차' || leave === '오후 반차') {
      el.leaveHelpText.textContent = `${leave} 선택됨 — 4시간이 인정(연차 0.5일 차감)되며, '업무' 탭에서 실제 출·퇴근 시간을 추가 입력할 수 있습니다.`;
    } else {
      el.leaveHelpText.textContent = '휴가를 선택하면 해당 날짜의 업무 시간에 자동 반영됩니다.';
    }
  }

  function renderInfoCard() {
    const stats = computeMonthStats(viewYear, viewMonthIndex);
    el.infoMonthScope.textContent = `${viewYear}년 ${viewMonthIndex + 1}월`;

    // 1. 총 업무 수행 시간
    el.statTotalWork.textContent = formatHoursMinutesFull(stats.totalMinutes);
    el.statWorkDaysSub.textContent = `기록 ${stats.workDays}일`;

    // 2. 일 평균 업무 시간
    el.statAvgWork.textContent = formatHoursMinutesFull(stats.avgMinutes);

    // 3. 잔여 근로 시간
    if (stats.remainingMinutes > 0) {
      el.statRemainingWork.textContent = formatHoursMinutesFull(stats.remainingMinutes);
      el.statRemainingSub.textContent = `의무 ${stats.mandatoryHours}시간 기준`;
    } else if (stats.remainingMinutes === 0) {
      el.statRemainingWork.textContent = '0시간 0분';
      el.statRemainingSub.textContent = '의무 근로 시간 달성!';
    } else {
      el.statRemainingWork.textContent = '0시간';
      el.statRemainingSub.textContent = `${formatHoursMinutes(Math.abs(stats.remainingMinutes))} 초과 달성`;
    }

    // 4. 8시간 기준 누적 초과/부족 (>0 그린, ===0 블루, <0 레드)
    el.statOverUnder.textContent = formatSignedMinutes(stats.overUnderMinutes);
    el.statDeltaCard.classList.toggle('is-positive', stats.overUnderMinutes > 0);
    el.statDeltaCard.classList.toggle('is-zero', stats.overUnderMinutes === 0);
    el.statDeltaCard.classList.toggle('is-negative', stats.overUnderMinutes < 0);
    if (stats.overUnderMinutes > 0) {
      el.statOverUnderSub.textContent = '기준 대비 초과 근무';
    } else if (stats.overUnderMinutes < 0) {
      el.statOverUnderSub.textContent = '기준 대비 부족 시간';
    } else {
      el.statOverUnderSub.textContent = '일 8시간 기준 일치';
    }

    // 4-B. 연간 연차 현황 (3월~2월 / 1월~12월 선택 가능, 공가·특별 제외, 반차 0.5)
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
    if (el.statUsedLeave) {
      el.statUsedLeave.textContent = formatLeaveDays(leaveStats.usedDays);
    }
    if (el.statRemainingLeave) {
      el.statRemainingLeave.textContent = formatLeaveDays(leaveStats.remainingDays);
    }
    if (el.statRemainingLeaveBox) {
      el.statRemainingLeaveBox.classList.toggle('is-leave-ok', leaveStats.remainingDays > 0);
      el.statRemainingLeaveBox.classList.toggle('is-leave-zero', leaveStats.remainingDays === 0);
      el.statRemainingLeaveBox.classList.toggle('is-leave-over', leaveStats.remainingDays < 0);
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

    // Highlight "오늘 업무 시간" in red when completed work is under 8 hours
    const isUnderEightHours =
      calc.hasCompletedWork &&
      !calc.isFullLeave &&
      calc.totalMinutes < STANDARD_DAY_MINUTES;
    if (el.todayHighlightCard) {
      el.todayHighlightCard.classList.toggle('is-under-8h', isUnderEightHours);
    }

    if (calc.isSpecialLeave) {
      el.statTodayWork.textContent = '특별 휴가';
      el.statExpectedOut.textContent = '연차 · 의무 근로 시간 미포함';
      el.statExpectedOut.classList.remove('hidden');
    } else if (calc.isFullLeave) {
      el.statTodayWork.textContent = '8시간 (휴가 인정)';
      el.statExpectedOut.classList.add('hidden');
    } else if (calc.hasCompletedWork) {
      if (calc.isHalfLeave && calc.actualWorkMinutes > 0) {
        el.statTodayWork.textContent = formatHoursMinutes(calc.totalMinutes);
        el.statExpectedOut.textContent = `${calc.leave} 4시간 + 실근무 ${formatHoursMinutes(calc.actualWorkMinutes)}`;
        el.statExpectedOut.classList.remove('hidden');
      } else if (calc.isHalfLeave && calc.inProgress && calc.expectedClockOut) {
        el.statTodayWork.textContent = '4시간 + 근무 중';
        el.statExpectedOut.textContent = `🏠 8시간 기준 예상 퇴근: ${calc.expectedClockOut}`;
        el.statExpectedOut.classList.remove('hidden');
      } else if (calc.isHalfLeave) {
        el.statTodayWork.textContent = '4시간 (반차 인정)';
        el.statExpectedOut.classList.add('hidden');
      } else {
        el.statTodayWork.textContent = formatHoursMinutes(calc.totalMinutes);
        el.statExpectedOut.classList.add('hidden');
      }
    } else if (calc.inProgress) {
      el.statTodayWork.textContent = '근무 중';
      if (calc.expectedClockOut) {
        el.statExpectedOut.textContent = `🏠 8시간 기준 예상 퇴근: ${calc.expectedClockOut}`;
        el.statExpectedOut.classList.remove('hidden');
      } else {
        el.statExpectedOut.classList.add('hidden');
      }
    } else {
      el.statTodayWork.textContent = '미입력';
      el.statExpectedOut.classList.add('hidden');
    }

    // 4 Daily Fields: 출근, 휴식, 퇴근, 기타
    el.infoClockIn.textContent = record && record.clockIn ? record.clockIn : '--:--';
    el.infoClockOut.textContent =
      record && record.clockOut
        ? (record.nextDay ? `익일 ${record.clockOut}` : record.clockOut)
        : '--:--';

    // 휴식 display (always summed; if auto-adjusted to 30m, shows 30분)
    if (calc.effectiveBreak > 0) {
      el.infoBreak.textContent = formatHoursMinutes(calc.effectiveBreak);
      if (record && Array.isArray(record.breaks) && record.breaks.length > 1) {
        el.infoBreakSub.textContent = `합산 (${record.breaks.join('+')})`;
      } else if (calc.breakAutoAdjusted) {
        el.infoBreakSub.textContent = '30분 미만 자동 변경';
      } else if (calc.effectiveBreak > MIN_BREAK_MINUTES) {
        el.infoBreakSub.textContent = '30분 초과 합산';
      } else {
        el.infoBreakSub.textContent = '';
      }
    } else {
      el.infoBreak.textContent = '0분';
      el.infoBreakSub.textContent = '';
    }

    // 기타 display (always summed)
    if (calc.otherSum > 0) {
      el.infoOther.textContent = formatHoursMinutes(calc.otherSum);
      if (record && Array.isArray(record.others) && record.others.length > 1) {
        el.infoOtherSub.textContent = `합산 (${record.others.join('+')})`;
      } else {
        el.infoOtherSub.textContent = '';
      }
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

  function handleDateClick(dateKey) {
    if (selectedDateKey === dateKey) {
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
  }

  function addBreakEntry(minutes) {
    const val = Math.floor(Number(minutes));
    if (!Number.isFinite(val) || val <= 0) {
      showToast('1분 이상의 숫자를 입력해 주세요.', 'warn');
      return;
    }
    draftBreaks.push(val);
    el.inputBreakMinutes.value = '';
    renderEntryChips();
    renderWorkPreview();

    const totalBreak = sumNumbers(draftBreaks);
    if (totalBreak > MIN_BREAK_MINUTES) {
      showToast('오늘의 휴식 시간이 30분보다 초과됐어요.', 'warn', 2000);
    }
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
  }

  function handleSaveWork() {
    if (!selectedDateKey) return;

    // Commit any pending typed number in break/other inputs
    const pendingBreak = getPendingMinutes(el.inputBreakMinutes);
    if (pendingBreak !== null) {
      draftBreaks.push(pendingBreak);
      el.inputBreakMinutes.value = '';
    }
    const pendingOther = getPendingMinutes(el.inputOtherMinutes);
    if (pendingOther !== null) {
      draftOthers.push(pendingOther);
      el.inputOtherMinutes.value = '';
    }

    const clockIn = el.inputClockIn.value;
    const clockOut = el.inputClockOut.value;
    const nextDay = el.inputNextDay.checked;

    const existing = state.records[selectedDateKey] || {};
    const leave = existing.leave || '';

    // Validate time order
    const inMin = parseTimeToMinutes(clockIn);
    const outMin = parseTimeToMinutes(clockOut);
    if (inMin !== null && outMin !== null && !nextDay && outMin < inMin) {
      showToast('퇴근 시간이 출근 시간보다 빠릅니다. 익일 퇴근을 체크하거나 시간을 확인해 주세요.', 'warn', 2500);
      return;
    }

    // Apply 30-minute break rule on save
    let finalBreaks = [...draftBreaks];
    const rawBreakSum = sumNumbers(finalBreaks);
    const hasWorkTime = Boolean(clockIn || clockOut);

    if (rawBreakSum > MIN_BREAK_MINUTES) {
      showToast('오늘의 휴식 시간이 30분보다 초과됐어요.', 'warn', 2000);
    } else if ((hasWorkTime || rawBreakSum > 0) && rawBreakSum < MIN_BREAK_MINUTES) {
      finalBreaks = [MIN_BREAK_MINUTES];
      draftBreaks = [MIN_BREAK_MINUTES];
    }

    // Clean empty record
    if (!clockIn && !clockOut && finalBreaks.length === 0 && draftOthers.length === 0 && !leave) {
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
      others: [...draftOthers],
      leave
    };

    const calc = computeDayWork(updatedRecord);
    state.records[selectedDateKey] = updatedRecord;
    state.dirtySinceBackup = (state.dirtySinceBackup || 0) + 1;
    saveState();
    renderAll();

    if (calc.negativeClamped) {
      showToast('휴식·기타 시간이 체류 시간을 초과하여 0분으로 저장되었습니다.', 'warn', 2500);
    } else if (rawBreakSum <= MIN_BREAK_MINUTES) {
      showToast('업무 시간이 저장되었습니다.');
    }
  }

  function handleLeaveChange() {
    if (!selectedDateKey) return;
    const leave = el.selectLeaveType.value;
    updateLeaveHelpText(leave);

    const existing = state.records[selectedDateKey] || {
      clockIn: '',
      clockOut: '',
      nextDay: false,
      breaks: [],
      others: [],
      leave: ''
    };

    if (isFullDayLeave(leave)) {
      state.records[selectedDateKey] = {
        clockIn: '',
        clockOut: '',
        nextDay: false,
        breaks: [],
        others: [],
        leave
      };
      loadDraftFromRecord(selectedDateKey);
    } else if (leave === '') {
      existing.leave = '';
      if (!existing.clockIn && !existing.clockOut && existing.breaks.length === 0 && existing.others.length === 0) {
        delete state.records[selectedDateKey];
      } else {
        state.records[selectedDateKey] = existing;
      }
    } else {
      existing.leave = leave;
      state.records[selectedDateKey] = existing;
    }

    state.dirtySinceBackup = (state.dirtySinceBackup || 0) + 1;
    saveState();
    renderAll();
    showToast(leave ? `'${leave}'가 적용되었습니다.` : '휴가가 해제되었습니다.');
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

    const rows = [
      ['Worker', workerLabel, '조회 월', `${viewYear}-${pad2(viewMonthIndex + 1)}`, '의무 근로 시간(h)', getMandatoryHours(viewYear, viewMonthIndex)],
      [],
      ['날짜', '요일', '휴가', '출근', '퇴근', '휴식(분)', '기타(분)', '총 업무 시간(분)', '총 업무 시간']
    ];

    for (let d = 1; d <= daysInMonth; d++) {
      const key = `${prefix}${pad2(d)}`;
      const rec = state.records[key];
      if (!rec) continue;
      const calc = computeDayWork(rec);
      const dow = WEEKDAYS_KO[new Date(viewYear, viewMonthIndex, d).getDay()];
      rows.push([
        key,
        dow,
        rec.leave || '',
        rec.clockIn || '',
        rec.clockOut ? (rec.nextDay ? `익일 ${rec.clockOut}` : rec.clockOut) : '',
        calc.effectiveBreak,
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
        version: '2.00',
        exportedAt: nowIso,
        data: state
      },
      null,
      2
    );
    downloadFile(payload, `LetsGoHome_backup_${today.key}.json`, 'application/json;charset=utf-8;');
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
        state = {
          workerName: typeof imported.workerName === 'string' ? imported.workerName : '',
          theme: imported.theme && THEME_META[imported.theme] ? imported.theme : (state.theme || 'navy'),
          leaveCycleMode: imported.leaveCycleMode === 'jan-dec' ? 'jan-dec' : (state.leaveCycleMode || 'mar-feb'),
          lastBackupAt: typeof imported.lastBackupAt === 'string' ? imported.lastBackupAt : new Date().toISOString(),
          backupSnoozeUntil: null,
          dirtySinceBackup: 0,
          mandatoryHoursByMonth:
            imported.mandatoryHoursByMonth && typeof imported.mandatoryHoursByMonth === 'object'
              ? imported.mandatoryHoursByMonth
              : {},
          totalAnnualLeaveByYear:
            imported.totalAnnualLeaveByYear && typeof imported.totalAnnualLeaveByYear === 'object'
              ? imported.totalAnnualLeaveByYear
              : {},
          records: imported.records
        };
        saveState();
        applyTheme(state.theme, false);
        if (selectedDateKey) loadDraftFromRecord(selectedDateKey);
        renderAll();
        closeModal('settingsModal');
        showToast('백업 데이터가 복원되었습니다.');
      } catch (err) {
        showToast('올바른 Let\'s go Home 백업 파일이 아닙니다.', 'warn', 2500);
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

    // Mandatory hours editable input (per month)
    el.mandatoryHoursInput.addEventListener('input', (e) => {
      const val = Number(e.target.value);
      if (Number.isFinite(val) && val > 0) {
        const mk = toMonthKey(viewYear, viewMonthIndex);
        state.mandatoryHoursByMonth[mk] = Math.round(val);
        saveState();
        renderInfoCard();
      }
    });

    el.mandatoryHoursInput.addEventListener('blur', () => {
      el.mandatoryHoursInput.value = getMandatoryHours(viewYear, viewMonthIndex);
    });

    // Total annual leave editable input (per 3월~익년 2월 leave cycle)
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
      viewYear = today.year;
      viewMonthIndex = today.monthIndex;
      selectedDateKey = null;
      activeColumn = null;
      renderAll();
    };
    el.btnGoToday.addEventListener('click', jumpToTodayMonth);
    el.btnCurrentMonthLabel.addEventListener('click', jumpToTodayMonth);

    el.btnJumpToTodayInfo.addEventListener('click', () => {
      viewYear = today.year;
      viewMonthIndex = today.monthIndex;
      selectedDateKey = null;
      activeColumn = null;
      renderAll();
    });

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
      if (activeColumn === 'work' && selectedDateKey) {
        loadDraftFromRecord(selectedDateKey);
      }
      renderDateActionPanel();
    });

    el.btnColLeave.addEventListener('click', () => {
      activeColumn = activeColumn === 'leave' ? null : 'leave';
      renderDateActionPanel();
    });

    // Quick "현재" time buttons
    document.querySelectorAll('.mini-now-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = document.getElementById(btn.dataset.target);
        if (!target) return;
        const now = new Date();
        target.value = `${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
        renderWorkPreview();
      });
    });

    // Live preview updates on time inputs
    [el.inputClockIn, el.inputClockOut, el.inputNextDay, el.inputBreakMinutes, el.inputOtherMinutes].forEach(
      (input) => {
        input.addEventListener('input', renderWorkPreview);
        input.addEventListener('change', renderWorkPreview);
      }
    );

    // CRITICAL REQUIREMENT: Touch/Focus on 휴식 field -> 2s toast
    const triggerBreakTouchNotice = () => {
      const now = Date.now();
      if (now - lastBreakFocusToastAt < 1800) return;
      lastBreakFocusToastAt = now;
      showToast('30분 미만으로 입력 시 30분으로 자동 변경됩니다.', 'info', 2000);
    };
    el.inputBreakMinutes.addEventListener('focus', triggerBreakTouchNotice);
    el.inputBreakMinutes.addEventListener('click', triggerBreakTouchNotice);

    // Add break / other entries
    el.btnAddBreak.addEventListener('click', () => addBreakEntry(el.inputBreakMinutes.value));
    el.inputBreakMinutes.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        addBreakEntry(el.inputBreakMinutes.value);
      }
    });

    el.btnAddOther.addEventListener('click', () => addOtherEntry(el.inputOtherMinutes.value));
    el.inputOtherMinutes.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        addOtherEntry(el.inputOtherMinutes.value);
      }
    });

    // Quick minute chips
    document.querySelectorAll('.quick-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        const min = Number(chip.dataset.min);
        if (chip.dataset.kind === 'break') {
          addBreakEntry(min);
        } else {
          addOtherEntry(min);
        }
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

    // Refresh App button (checks Service Worker update then reloads)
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

    // Floating "맨위로" Button
    el.btnScrollTop.addEventListener('click', () => {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });

    // Bottom "종료" Button (Avoids destructive window.close blank screen on mobile/PWA)
    el.btnExitApp.addEventListener('click', () => openModal('exitModal'));
    el.btnConfirmExit.addEventListener('click', () => {
      saveState();
      closeModal('exitModal');
      el.exitedScreen.classList.remove('hidden');
      if (window.opener && !window.opener.closed) {
        try {
          window.close();
        } catch (err) {
          // Exited overlay already shown cleanly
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

    // v2.00 Cloud Modal & Google Login Events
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

    // Sync Conflict Resolution Buttons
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

    // Auto-flush pending cloud uploads when phone reconnects to Internet
    window.addEventListener('online', () => {
      renderCloudUI();
      if (cloudState.user && state.pendingCloudUpload) {
        flushCloudUpload(true);
      }
    });
    window.addEventListener('offline', () => {
      renderCloudUI();
    });
    el.btnExportCsv.addEventListener('click', exportMonthCsv);
    el.btnExportJson.addEventListener('click', () => exportJsonBackup(false));

    // One-Touch Backup Banner Actions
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

    // Pre-Reset Backup Prompt Modal
    el.btnResetMonthData.addEventListener('click', () => {
      const label = `${viewYear}년 ${viewMonthIndex + 1}월`;
      const prefix = `${viewYear}-${pad2(viewMonthIndex + 1)}-`;
      const monthCount = Object.keys(state.records).filter((k) => k.startsWith(prefix)).length;
      if (monthCount === 0) {
        showToast(`${label}에 삭제할 기록이 없습니다.`, 'warn');
        return;
      }
      el.resetConfirmDesc.textContent =
        `${label}의 기록 ${monthCount}건이 삭제됩니다. 삭제 전 안전하게 JSON 백업 파일을 먼저 저장할까요?`;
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
    [el.installModal, el.themeModal, el.settingsModal, el.exitModal, el.resetConfirmModal, el.cloudModal, el.syncConflictModal].forEach((backdrop) => {
      if (!backdrop) return;
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) backdrop.classList.add('hidden');
      });
    });

    // PWA install prompt listener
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

  applyTheme(state.theme, false);
  bindEvents();
  renderAll();
  requestPersistentStorage();
  initCloudIntegration();
  registerServiceWorker();
})();
