import type pg from 'pg';
import { hashPassword } from '../auth/password.js';
import { config } from '../config.js';
import { one, tx } from '../db.js';

/**
 * Demo data for a fictional snack plant with two lines. Everything here is
 * invented: people, machines, faults and part numbers. Timestamps are relative
 * to "now" so the dashboards always have a fresh month of history.
 */

type Locale = 'ar' | 'en';
type L10n = Record<Locale, string>;

const USERS: { email: string; name: L10n; role: 'technician' | 'supervisor' }[] = [
  { email: 'supervisor@turs.demo', name: { ar: 'لينا حداد', en: 'Lina Haddad' }, role: 'supervisor' },
  { email: 'omar@turs.demo', name: { ar: 'عمر صالح', en: 'Omar Saleh' }, role: 'technician' },
  { email: 'yousef@turs.demo', name: { ar: 'يوسف ناصر', en: 'Yousef Nasser' }, role: 'technician' },
  { email: 'rami@turs.demo', name: { ar: 'رامي خوري', en: 'Rami Khoury' }, role: 'technician' },
];

const LINES = [
  { code: 'PKG-A', ar: 'خط التعبئة A', en: 'Packaging line A' },
  { code: 'WFR-B', ar: 'خط الويفر B', en: 'Wafer line B' },
];

const MACHINES = [
  { line: 'PKG-A', code: 'FW-01', ar: 'آلة التغليف الانسيابي', en: 'Flow wrapper', crit: 'high' },
  { line: 'PKG-A', code: 'MW-02', ar: 'ميزان متعدد الرؤوس', en: 'Multihead weigher', crit: 'high' },
  { line: 'PKG-A', code: 'CT-03', ar: 'آلة تعبئة الكراتين', en: 'Cartoner', crit: 'high' },
  { line: 'PKG-A', code: 'LB-04', ar: 'طابعة وملصقة العبوات', en: 'Print & apply labeller', crit: 'medium' },
  { line: 'PKG-A', code: 'CP-05', ar: 'آلة تجميع الصناديق', en: 'Case packer', crit: 'medium' },
  { line: 'PKG-A', code: 'MD-06', ar: 'كاشف المعادن', en: 'Metal detector', crit: 'high' },
  { line: 'WFR-B', code: 'OV-11', ar: 'فرن الويفر', en: 'Wafer oven', crit: 'high' },
  { line: 'WFR-B', code: 'CR-12', ar: 'موزّع الكريمة', en: 'Cream spreader', crit: 'medium' },
  { line: 'WFR-B', code: 'CL-13', ar: 'نفق التبريد', en: 'Cooling tunnel', crit: 'medium' },
  { line: 'WFR-B', code: 'CU-14', ar: 'آلة تقطيع الويفر', en: 'Wafer cutter', crit: 'medium' },
  { line: 'WFR-B', code: 'CV-15', ar: 'سير النقل الرئيسي', en: 'Main transfer conveyor', crit: 'low' },
];

/** `stock` is the quantity on the shelf once the seed has finished. */
const PARTS = [
  {
    sku: 'SNS-IND-M18',
    ar: 'حساس تقاربي حثّي M18',
    en: 'Inductive proximity sensor M18',
    unit: 'pcs',
    stock: 6,
    min: 4,
    loc: 'A1-03',
  },
  {
    sku: 'SNS-PHO-RFL',
    ar: 'حساس ضوئي عاكس',
    en: 'Retro-reflective photoelectric sensor',
    unit: 'pcs',
    stock: 3,
    min: 3,
    loc: 'A1-04',
  },
  {
    sku: 'BLT-T10-1200',
    ar: 'سير توقيت T10 بطول 1200 مم',
    en: 'Timing belt T10, 1200 mm',
    unit: 'pcs',
    stock: 2,
    min: 2,
    loc: 'B2-01',
  },
  {
    sku: 'VAC-CUP-30',
    ar: 'كأس شفط 30 مم',
    en: 'Vacuum cup 30 mm',
    unit: 'pcs',
    stock: 24,
    min: 10,
    loc: 'B1-07',
  },
  {
    sku: 'PNE-SEAL-32',
    ar: 'طقم جوانات أسطوانة هوائية 32 مم',
    en: 'Pneumatic cylinder seal kit 32 mm',
    unit: 'set',
    stock: 5,
    min: 2,
    loc: 'B1-02',
  },
  {
    sku: 'VLV-SOL-52',
    ar: 'صمام كهرومغناطيسي 5/2',
    en: 'Solenoid valve 5/2',
    unit: 'pcs',
    stock: 4,
    min: 2,
    loc: 'B1-05',
  },
  {
    sku: 'BRG-6204-2RS',
    ar: 'محمل كروي مقاس 6204',
    en: 'Ball bearing 6204-2RS',
    unit: 'pcs',
    stock: 12,
    min: 6,
    loc: 'C1-01',
  },
  {
    sku: 'FUS-10A-GG',
    ar: 'مصهر 10 أمبير gG',
    en: 'Fuse 10 A gG',
    unit: 'pcs',
    stock: 30,
    min: 10,
    loc: 'D1-01',
  },
  {
    sku: 'CNT-9A-24V',
    ar: 'كونتاكتور 9 أمبير بملف 24 فولت',
    en: 'Contactor 9 A, 24 V coil',
    unit: 'pcs',
    stock: 1,
    min: 2,
    loc: 'D1-04',
  },
  {
    sku: 'ENC-INC-1024',
    ar: 'مشفّر تزايدي 1024 نبضة',
    en: 'Incremental encoder, 1024 ppr',
    unit: 'pcs',
    stock: 2,
    min: 1,
    loc: 'A2-01',
  },
  {
    sku: 'RBN-TT-110',
    ar: 'شريط طباعة حراري 110 مم',
    en: 'Thermal transfer ribbon 110 mm',
    unit: 'pcs',
    stock: 8,
    min: 4,
    loc: 'E1-02',
  },
  {
    sku: 'HTR-CRT-500',
    ar: 'سخّان خرطوشي 500 واط',
    en: 'Cartridge heater 500 W',
    unit: 'pcs',
    stock: 4,
    min: 2,
    loc: 'C2-03',
  },
  {
    sku: 'KNF-SEAL-FW',
    ar: 'سكين اللحام العرضي',
    en: 'Cross-seal knife set',
    unit: 'set',
    stock: 1,
    min: 1,
    loc: 'C2-01',
  },
  {
    sku: 'LUB-FG-1',
    ar: 'شحم غذائي NSF H1',
    en: 'Food-grade grease NSF H1',
    unit: 'kg',
    stock: 5,
    min: 2,
    loc: 'F1-01',
  },
];

interface Fault {
  machine: string;
  /** How many times it happened in the last 30 days. */
  times: number;
  category: string;
  stops: boolean;
  priority: 'low' | 'medium' | 'high' | 'critical';
  /** Minutes from report to resolution: [min, max]. */
  duration: [number, number];
  title: L10n;
  cause: L10n;
  fix: L10n;
  /** [sku, qty, probability] */
  parts?: [string, number, number][];
}

const FAULTS: Fault[] = [
  {
    machine: 'FW-01',
    times: 6,
    category: 'sensor',
    stops: true,
    priority: 'high',
    duration: [35, 70],
    title: { ar: 'توقف متكرر: علامة الطباعة لا تُقرأ', en: 'Repeated stops: print mark not detected' },
    cause: {
      ar: 'عدسة الحساس الضوئي متسخة ببقايا الفيلم وخرجت عن المحاذاة',
      en: 'Photoelectric sensor lens coated with film dust and out of alignment',
    },
    fix: {
      ar: 'تنظيف العدسة وإعادة المحاذاة وضبط الحساسية',
      en: 'Cleaned the lens, realigned the bracket and re-taught sensitivity',
    },
    parts: [['SNS-PHO-RFL', 1, 0.34]],
  },
  {
    machine: 'FW-01',
    times: 3,
    category: 'electrical',
    stops: true,
    priority: 'critical',
    duration: [45, 95],
    title: { ar: 'انخفاض حرارة فك اللحام العرضي', en: 'Cross-seal jaw temperature dropping' },
    cause: {
      ar: 'سخّان خرطوشي مفتوح الدارة في الفك السفلي',
      en: 'Open-circuit cartridge heater in the lower jaw',
    },
    fix: {
      ar: 'تبديل السخّان والتحقق من مقاومة السخّانات الأخرى',
      en: 'Replaced the heater and checked the resistance of the remaining ones',
    },
    parts: [['HTR-CRT-500', 1, 1]],
  },
  {
    machine: 'FW-01',
    times: 3,
    category: 'mechanical',
    stops: true,
    priority: 'high',
    duration: [25, 60],
    title: { ar: 'انزلاق سير التغذية', en: 'Infeed belt slipping' },
    cause: { ar: 'تمدّد سير التوقيت وارتخاء الشدّاد', en: 'Timing belt stretched and tensioner backed off' },
    fix: { ar: 'إعادة شدّ السير وتثبيت الشدّاد', en: 'Retensioned the belt and locked the tensioner' },
    parts: [['BLT-T10-1200', 1, 0.34]],
  },
  {
    machine: 'FW-01',
    times: 1,
    category: 'mechanical',
    stops: true,
    priority: 'critical',
    duration: [80, 125],
    title: { ar: 'اللحام العرضي غير محكم', en: 'Cross seal not closing properly' },
    cause: { ar: 'تآكل حافة سكين اللحام', en: 'Worn edge on the sealing knife' },
    fix: { ar: 'تبديل طقم السكين وضبط ضغط الفك', en: 'Fitted a new knife set and reset jaw pressure' },
    parts: [['KNF-SEAL-FW', 1, 1]],
  },
  {
    machine: 'CT-03',
    times: 5,
    category: 'pneumatic',
    stops: true,
    priority: 'high',
    duration: [20, 50],
    title: { ar: 'الشفّاط لا يلتقط الكرتونة', en: 'Carton not picked up by suction' },
    cause: {
      ar: 'كؤوس شفط متشققة وفلتر التفريغ مسدود جزئيًا',
      en: 'Cracked vacuum cups and a partly blocked vacuum filter',
    },
    fix: { ar: 'تبديل الكؤوس وتنظيف الفلتر', en: 'Replaced the cups and cleaned the filter' },
    parts: [['VAC-CUP-30', 4, 1]],
  },
  {
    machine: 'CT-03',
    times: 3,
    category: 'material',
    stops: true,
    priority: 'medium',
    duration: [10, 30],
    title: { ar: 'انحشار كراتين في مخزن التغذية', en: 'Carton jam in the magazine' },
    cause: { ar: 'دفعة كراتين ملتوية من المورّد', en: 'Warped carton batch from the supplier' },
    fix: {
      ar: 'إزالة الانحشار وضبط الموجّهات وعزل الدفعة',
      en: 'Cleared the jam, adjusted the guides and quarantined the batch',
    },
  },
  {
    machine: 'CT-03',
    times: 2,
    category: 'pneumatic',
    stops: true,
    priority: 'high',
    duration: [45, 80],
    title: { ar: 'أسطوانة الدفع بطيئة', en: 'Pusher cylinder moving slowly' },
    cause: { ar: 'تسريب هواء من جوانات المكبس', en: 'Air leaking past the piston seals' },
    fix: {
      ar: 'تبديل طقم الجوانات وضبط صمامات التحكم بالسرعة',
      en: 'Replaced the seal kit and reset the flow controls',
    },
    parts: [['PNE-SEAL-32', 1, 1]],
  },
  {
    machine: 'MW-02',
    times: 3,
    category: 'control',
    stops: true,
    priority: 'medium',
    duration: [15, 40],
    title: { ar: 'خطأ معايرة في رأس الوزن 7', en: 'Calibration error on weigh head 7' },
    cause: { ar: 'تراكم المنتج على قادوس الوزن', en: 'Product build-up on the weigh hopper' },
    fix: {
      ar: 'تنظيف القادوس وإعادة معايرة الصفر والمدى',
      en: 'Cleaned the hopper and redid zero and span calibration',
    },
  },
  {
    machine: 'MW-02',
    times: 2,
    category: 'electrical',
    stops: true,
    priority: 'high',
    duration: [20, 45],
    title: { ar: 'توقف الهزّاز الرئيسي', en: 'Main vibratory feeder stopped' },
    cause: { ar: 'احتراق المصهر بعد سخونة ملف الهزّاز', en: 'Fuse blown after the feeder coil overheated' },
    fix: {
      ar: 'تبديل المصهر وقياس تيار الملف وتنظيف فتحات التهوية',
      en: 'Replaced the fuse, measured coil current and cleared the vents',
    },
    parts: [['FUS-10A-GG', 1, 1]],
  },
  {
    machine: 'LB-04',
    times: 3,
    category: 'material',
    stops: false,
    priority: 'medium',
    duration: [10, 25],
    title: { ar: 'الطباعة باهتة على الملصق', en: 'Faded print on labels' },
    cause: { ar: 'تجعّد شريط الطباعة قرب نهايته', en: 'Ribbon wrinkling near the end of the roll' },
    fix: { ar: 'تبديل الشريط وتنظيف رأس الطباعة', en: 'Changed the ribbon and cleaned the printhead' },
    parts: [['RBN-TT-110', 1, 1]],
  },
  {
    machine: 'LB-04',
    times: 1,
    category: 'sensor',
    stops: true,
    priority: 'medium',
    duration: [15, 30],
    title: { ar: 'الملصق لا يُوضع في موضعه', en: 'Label applied off position' },
    cause: {
      ar: 'تحرّك حساس المنتج عن موضعه بعد التنظيف',
      en: 'Product sensor knocked out of position during cleaning',
    },
    fix: { ar: 'إعادة تثبيت الحساس وضبط التأخير', en: 'Refitted the sensor and reset the apply delay' },
  },
  {
    machine: 'CP-05',
    times: 1,
    category: 'mechanical',
    stops: false,
    priority: 'medium',
    duration: [40, 70],
    title: { ar: 'ضجيج في محمل عمود الإدارة', en: 'Noise from the drive shaft bearing' },
    cause: { ar: 'تآكل المحمل بسبب نقص التشحيم', en: 'Bearing worn from lack of lubrication' },
    fix: {
      ar: 'تبديل المحملين أثناء تبديل المنتج',
      en: 'Replaced both bearings during the product changeover',
    },
    parts: [['BRG-6204-2RS', 2, 1]],
  },
  {
    machine: 'MD-06',
    times: 2,
    category: 'operator',
    stops: true,
    priority: 'high',
    duration: [10, 20],
    title: { ar: 'رفض كاذب متكرر من كاشف المعادن', en: 'Repeated false rejects on the metal detector' },
    cause: {
      ar: 'اختيار برنامج منتج خاطئ بعد التبديل',
      en: 'Wrong product recipe selected after the changeover',
    },
    fix: {
      ar: 'تحميل البرنامج الصحيح وتمرير قطع الاختبار',
      en: 'Loaded the right recipe and passed the test pieces',
    },
  },
  {
    machine: 'OV-11',
    times: 2,
    category: 'electrical',
    stops: true,
    priority: 'critical',
    duration: [55, 110],
    title: { ar: 'منطقة التسخين 3 لا تصل إلى الحرارة المطلوبة', en: 'Heating zone 3 not reaching setpoint' },
    cause: { ar: 'احتراق تلامسات الكونتاكتور', en: 'Burnt contactor contacts' },
    fix: {
      ar: 'تبديل الكونتاكتور وشدّ أطراف التوصيل',
      en: 'Replaced the contactor and retightened the terminals',
    },
    parts: [['CNT-9A-24V', 1, 0.5]],
  },
  {
    machine: 'OV-11',
    times: 2,
    category: 'sensor',
    stops: true,
    priority: 'high',
    duration: [15, 35],
    title: { ar: 'قراءة حرارة غير مستقرة في الفرن', en: 'Unstable oven temperature reading' },
    cause: { ar: 'ارتخاء طرف المزدوجة الحرارية', en: 'Loose thermocouple terminal' },
    fix: {
      ar: 'شدّ الأطراف وفحص القراءة بمقياس مرجعي',
      en: 'Tightened the terminals and checked against a reference probe',
    },
  },
  {
    machine: 'CR-12',
    times: 2,
    category: 'mechanical',
    stops: true,
    priority: 'medium',
    duration: [25, 55],
    title: { ar: 'سماكة الكريمة غير متساوية', en: 'Uneven cream thickness' },
    cause: { ar: 'تآكل كاشطة الأسطوانة', en: 'Worn roller scraper' },
    fix: { ar: 'ضبط الفجوة وتبديل الكاشطة', en: 'Reset the gap and fitted a new scraper' },
  },
  {
    machine: 'CL-13',
    times: 1,
    category: 'control',
    stops: true,
    priority: 'high',
    duration: [40, 75],
    title: { ar: 'إنذار سرعة سير نفق التبريد', en: 'Cooling tunnel belt speed alarm' },
    cause: { ar: 'انقطاع متقطع في إشارة المشفّر', en: 'Intermittent encoder signal dropout' },
    fix: { ar: 'تبديل المشفّر والوصلة المرنة', en: 'Replaced the encoder and its flexible coupling' },
    parts: [['ENC-INC-1024', 1, 1]],
  },
  {
    machine: 'CU-14',
    times: 2,
    category: 'mechanical',
    stops: true,
    priority: 'medium',
    duration: [20, 45],
    title: { ar: 'قطع غير منتظم للويفر', en: 'Irregular wafer cuts' },
    cause: { ar: 'ارتخاء أسلاك القطع', en: 'Slack cutting wires' },
    fix: { ar: 'إعادة شدّ الأسلاك وتبديل سلكين', en: 'Retensioned the frame and replaced two wires' },
  },
  {
    machine: 'CV-15',
    times: 1,
    category: 'sensor',
    stops: false,
    priority: 'medium',
    duration: [15, 35],
    title: { ar: 'السير لا يتوقف عند التراكم', en: 'Conveyor does not stop on accumulation' },
    cause: { ar: 'تضرّر الحساس التقاربي بصدمة', en: 'Proximity sensor damaged by an impact' },
    fix: { ar: 'تبديل الحساس وتركيب واقٍ', en: 'Replaced the sensor and added a guard' },
    parts: [['SNS-IND-M18', 1, 1]],
  },
  {
    machine: 'CV-15',
    times: 2,
    category: 'other',
    stops: false,
    priority: 'low',
    duration: [30, 50],
    title: { ar: 'تشحيم دوري لمحامل السير', en: 'Scheduled conveyor bearing lubrication' },
    cause: { ar: 'صيانة وقائية حسب الخطة', en: 'Planned preventive maintenance' },
    fix: { ar: 'تشحيم جميع النقاط حسب الخطة', en: 'Greased all points per the plan' },
    parts: [['LUB-FG-1', 1, 1]],
  },
];

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Small deterministic PRNG so every reset produces the same story. */
function mulberry32(seedValue: number) {
  let a = seedValue;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

export async function isSeeded(): Promise<boolean> {
  const row = await one<{ n: number }>('select count(*) as n from users');
  return (row?.n ?? 0) > 0;
}

export async function seed(options: { locale: Locale; password: string }) {
  const { locale } = options;
  const rand = mulberry32(20261130);
  const between = (lo: number, hi: number) => lo + Math.floor(rand() * (hi - lo + 1));
  const now = Date.now();
  const passwordHash = await hashPassword(options.password);

  return tx(async (db) => {
    const insert = async (sql: string, params: unknown[]) =>
      (await db.query<{ id: number }>(`${sql} returning id`, params)).rows[0]!.id;

    // --- people and plant layout -------------------------------------------
    const userIds = new Map<string, number>();
    for (const u of USERS) {
      userIds.set(
        u.email,
        await insert(
          `insert into users (email, full_name, role, password_hash, created_at)
           values ($1, $2, $3, $4, $5)`,
          [u.email, u.name[locale], u.role, passwordHash, new Date(now - 60 * DAY)],
        ),
      );
    }
    const supervisor = userIds.get('supervisor@turs.demo')!;
    const omar = userIds.get('omar@turs.demo')!;
    const yousef = userIds.get('yousef@turs.demo')!;
    const technicians = [omar, yousef, userIds.get('rami@turs.demo')!];
    const anyone = [supervisor, ...technicians];
    const pick = <T>(list: T[]) => list[Math.floor(rand() * list.length)]!;

    const lineIds = new Map<string, number>();
    for (const [i, l] of LINES.entries()) {
      lineIds.set(
        l.code,
        await insert('insert into lines (code, name_ar, name_en, sort_order) values ($1, $2, $3, $4)', [
          l.code,
          l.ar,
          l.en,
          i,
        ]),
      );
    }
    const machineIds = new Map<string, number>();
    for (const m of MACHINES) {
      machineIds.set(
        m.code,
        await insert(
          `insert into machines (line_id, code, name_ar, name_en, criticality, created_at)
           values ($1, $2, $3, $4, $5, $6)`,
          [lineIds.get(m.line), m.code, m.ar, m.en, m.crit, new Date(now - 60 * DAY)],
        ),
      );
    }

    // Parts exist before the work orders that consume them; their stock and
    // ledger are filled in at the end, once all consumption is known.
    const openingAt = new Date(now - 35 * DAY);
    const partIds = new Map<string, number>();
    for (const part of PARTS) {
      partIds.set(
        part.sku,
        await insert(
          `insert into parts (sku, name_ar, name_en, unit, stock_qty, min_qty, location, created_at, updated_at)
           values ($1, $2, $3, $4, 0, $5, $6, $7, $7)`,
          [part.sku, part.ar, part.en, part.unit, part.min, part.loc, openingAt],
        ),
      );
    }

    // --- a month of resolved faults ----------------------------------------
    interface Movement {
      sku: string;
      delta: number;
      reason: 'restock' | 'consume';
      at: number;
      userId: number;
      orderId?: number;
      note?: string;
    }
    const movements: Movement[] = [];
    const usedSlots = new Set<string>();
    let historic = 0;

    const addOrder = async (o: {
      fault: Fault;
      stops?: boolean;
      reportedAt: number;
      reporter: number;
      assignee?: number;
      startedAt?: number;
      resolvedAt?: number;
      notes?: { at: number; by: number; text: L10n }[];
      parts?: { sku: string; qty: number; at: number }[];
    }) => {
      const status = o.resolvedAt ? 'done' : o.assignee ? 'in_progress' : 'open';
      const done = status === 'done';
      const id = await insert(
        `insert into work_orders
           (machine_id, title, priority, status, stops_line, category, root_cause, resolution,
            reported_by, assigned_to, reported_at, started_at, resolved_at)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
        [
          machineIds.get(o.fault.machine),
          o.fault.title[locale],
          o.fault.priority,
          status,
          o.stops ?? o.fault.stops,
          done ? o.fault.category : null,
          done ? o.fault.cause[locale] : null,
          done ? o.fault.fix[locale] : null,
          o.reporter,
          o.assignee ?? null,
          new Date(o.reportedAt),
          o.startedAt ? new Date(o.startedAt) : null,
          o.resolvedAt ? new Date(o.resolvedAt) : null,
        ],
      );
      const event = (kind: string, by: number, at: number, note: string | null = null, meta = {}) =>
        db.query(
          `insert into work_order_events (work_order_id, user_id, kind, note, meta, created_at)
           values ($1, $2, $3, $4, $5, $6)`,
          [id, by, kind, note, JSON.stringify(meta), new Date(at)],
        );
      await event('reported', o.reporter, o.reportedAt);
      if (o.assignee && o.startedAt) await event('claimed', o.assignee, o.startedAt);
      for (const n of o.notes ?? []) await event('note', n.by, n.at, n.text[locale]);
      for (const p of o.parts ?? []) {
        const part = PARTS.find((x) => x.sku === p.sku)!;
        await event('part_used', o.assignee!, p.at, null, {
          partId: partIds.get(p.sku),
          sku: p.sku,
          unit: part.unit,
          qty: p.qty,
        });
        movements.push({
          sku: p.sku,
          delta: -p.qty,
          reason: 'consume',
          at: p.at,
          userId: o.assignee!,
          orderId: id,
        });
      }
      if (o.assignee && o.resolvedAt) await event('resolved', o.assignee, o.resolvedAt);
      return id;
    };

    for (const fault of FAULTS) {
      for (let i = 0; i < fault.times; i++) {
        // One fault per machine per 3-hour block, so stoppages never overlap.
        let day: number, block: number, key: string;
        do {
          day = between(1, 29);
          block = between(0, 7);
          key = `${fault.machine}:${day}:${block}`;
        } while (usedSlots.has(key));
        usedSlots.add(key);

        const reportedAt = now - day * DAY - (7 - block) * 3 * HOUR + between(0, 50) * MINUTE;
        const duration = between(fault.duration[0], fault.duration[1]) * MINUTE;
        const startedAt = reportedAt + between(2, 9) * MINUTE;
        const resolvedAt = reportedAt + duration;
        const parts = (fault.parts ?? [])
          .filter(([, , probability]) => rand() < probability)
          .map(([sku, qty]) => ({ sku, qty, at: reportedAt + Math.floor(duration * 0.6) }));
        await addOrder({
          fault,
          reportedAt,
          reporter: pick(anyone),
          assignee: pick(technicians),
          startedAt,
          resolvedAt,
          parts,
        });
        historic++;
      }
    }

    // --- what is happening on the floor right now ---------------------------
    const fault = (machine: string, index = 0) => FAULTS.filter((f) => f.machine === machine)[index]!;

    // A stoppage in progress: the live downtime clock on the floor view.
    await addOrder({
      fault: fault('CT-03'),
      reportedAt: now - 26 * MINUTE,
      reporter: supervisor,
      assignee: omar,
      startedAt: now - 22 * MINUTE,
      notes: [
        {
          at: now - 12 * MINUTE,
          by: omar,
          text: {
            ar: 'ثلاثة كؤوس متشققة في الصف الأيسر. أبدّلها الآن وأفحص الفلتر.',
            en: 'Three cracked cups on the left row. Swapping them now, then checking the filter.',
          },
        },
      ],
      parts: [{ sku: 'VAC-CUP-30', qty: 3, at: now - 9 * MINUTE }],
    });
    // Waiting for someone to pick it up.
    await addOrder({
      fault: fault('OV-11', 1),
      stops: false,
      reportedAt: now - 48 * MINUTE,
      reporter: supervisor,
    });
    await addOrder({ fault: fault('CV-15', 1), reportedAt: now - 3 * HOUR, reporter: yousef });
    // Non-stopping job that has been open since earlier today.
    await addOrder({
      fault: fault('CP-05'),
      reportedAt: now - 5 * HOUR,
      reporter: omar,
      assignee: yousef,
      startedAt: now - 4.5 * HOUR,
      notes: [
        {
          at: now - 4 * HOUR,
          by: yousef,
          text: {
            ar: 'المحمل يحتاج تبديلًا. أجّلناه إلى تبديل المنتج القادم حتى لا نوقف الخط.',
            en: 'Bearing needs replacing. Deferred to the next changeover so the line keeps running.',
          },
        },
      ],
    });

    // --- spare parts and their ledger ---------------------------------------
    movements.push(
      {
        sku: 'VAC-CUP-30',
        delta: 20,
        reason: 'restock',
        at: now - 12 * DAY,
        userId: supervisor,
        note: 'PO-1182',
      },
      {
        sku: 'FUS-10A-GG',
        delta: 20,
        reason: 'restock',
        at: now - 20 * DAY,
        userId: supervisor,
        note: 'PO-1167',
      },
    );
    movements.sort((a, b) => a.at - b.at);

    for (const part of PARTS) {
      const partId = partIds.get(part.sku)!;
      const own = movements.filter((m) => m.sku === part.sku);
      // Opening balance that lands exactly on `part.stock`, raised if the
      // shelf would otherwise run dry somewhere along the way.
      let opening = part.stock - own.reduce((sum, m) => sum + m.delta, 0);
      let running = opening;
      let lowest = opening;
      for (const m of own) lowest = Math.min(lowest, (running += m.delta));
      if (lowest < 0) opening -= lowest;

      let balance = opening;
      if (opening > 0) await ledger(db, partId, supervisor, 'initial', opening, opening, openingAt);
      for (const m of own) {
        balance += m.delta;
        await ledger(db, partId, m.userId, m.reason, m.delta, balance, new Date(m.at), m.orderId, m.note);
      }
      await db.query('update parts set stock_qty = $2, updated_at = $3 where id = $1', [
        partId,
        balance,
        new Date(own.at(-1)?.at ?? openingAt.getTime()),
      ]);
    }

    // --- handover notes for the running shift --------------------------------
    await db.query(
      `insert into handover_notes (shift_date, shift, user_id, note, created_at)
       select s.shift_date, s.shift, $2, $3, now() - interval '15 minutes'
         from shift_at($1) as s`,
      [
        config.plantTz,
        yousef,
        locale === 'ar'
          ? 'محمل CP-05 يصدر ضجيجًا لكنه يعمل. القطعتان محجوزتان على الرف C1-01 لتبديل المنتج القادم.'
          : 'CP-05 bearing is noisy but running. Two bearings are set aside on shelf C1-01 for the next changeover.',
      ],
    );

    return {
      users: USERS.length,
      machines: MACHINES.length,
      parts: PARTS.length,
      workOrders: historic + 4,
    };
  });
}

async function ledger(
  db: pg.PoolClient,
  partId: number,
  userId: number,
  reason: string,
  delta: number,
  balanceAfter: number,
  at: Date,
  workOrderId?: number,
  note?: string,
) {
  await db.query(
    `insert into stock_movements
       (part_id, work_order_id, user_id, reason, delta, balance_after, note, created_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [partId, workOrderId ?? null, userId, reason, delta, balanceAfter, note ?? null, at],
  );
}
