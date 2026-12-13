export type ProjectType = '夏令营' | '预推免' | '正式推免' | '宣讲会' | '入营名单' | '推免' | '九推';

export type PublicProjectStatus = '未开始' | '报名中' | '即将截止' | '已截止' | '活动中' | '已结束';

export type DeadlineLevel = 'today' | 'within3days' | 'within7days' | 'future' | 'expired';

export type UserProjectStatus = '已收藏' | '准备材料中' | '已提交' | '待考核' | '已通过' | '未通过' | '已放弃';

export type PriorityLevel = '高' | '中' | '低';

export type ResultStatus = '未出结果' | '待确认' | '已通过' | '未通过';

export type MaterialChecklistKey =
  | 'cvReady'
  | 'transcriptReady'
  | 'rankingProofReady'
  | 'recommendationReady'
  | 'personalStatementReady'
  | 'contactSupervisorDone';

/**
 * Files that can be prepared and submitted with an application.
 *
 * `contactSupervisorDone` deliberately remains on `UserProjectRecord` for
 * backwards-compatible contact tracking, but it is a workflow signal rather
 * than a document and must never be included in material completion totals.
 */
export type DocumentMaterialChecklistKey = Exclude<MaterialChecklistKey, 'contactSupervisorDone'>;

export type ChangeLogEntry = {
  date: string;
  field: string;
  change: string;
};

export type HistoryRecord = {
  year: number;
  publishDate: string;
  deadlineDate: string;
  summary: string;
};

export type PublicNoticeProject = {
  id: string;
  schoolName: string;
  departmentName: string;
  projectName: string;
  projectType: ProjectType;
  discipline: string;
  publishDate: string;
  deadlineDate: string;
  eventStartDate: string;
  eventEndDate: string;
  applyLink: string;
  sourceLink: string;
  requirements: string;
  materialsRequired: string[];
  examInterviewInfo: string;
  contactInfo: string;
  remarks: string;
  tags: string[];
  status: PublicProjectStatus;
  year: number;
  deadlineLevel: DeadlineLevel;
  sourceSite: string;
  collectedAt: string;
  updatedAt: string;
  lastCheckedAt: string;
  isVerified: boolean;
  changeLog: ChangeLogEntry[];
  historyRecords: HistoryRecord[];
};

export type UserProjectRecord = {
  userProjectId: string;
  /** Only present after a server receipt; missing on device-only records. */
  syncRevision?: number;
  userId: string;
  projectId: string;
  isFavorited: boolean;
  myStatus: UserProjectStatus;
  priorityLevel: PriorityLevel;
  materialsProgress: number;
  cvReady: boolean;
  transcriptReady: boolean;
  rankingProofReady: boolean;
  recommendationReady: boolean;
  personalStatementReady: boolean;
  contactSupervisorDone: boolean;
  submittedAt: string;
  interviewTime: string;
  resultStatus: ResultStatus;
  myNotes: string;
  customReminderEnabled: boolean;
};

export type FieldGuideCategory = '项目基础信息' | '个人申请记录' | '整理与变更信息';

export type FieldGuideItem = {
  key: string;
  label: string;
  category: FieldGuideCategory;
  description: string;
  example: string;
};

export type ApplicationColumnPreset = {
  key: string;
  label: string;
  description: string;
  sample: string;
  required: boolean;
};

export type StatusDefinition = {
  label: string;
  meaning: string;
  nextAction: string;
};

export const projectTypeOptions: Array<'全部类型' | ProjectType> = [
  '全部类型',
  '夏令营',
  '预推免',
  '正式推免',
  '宣讲会',
  '入营名单',
  '推免',
  '九推'
];

export const publicStatusOptions: Array<'全部状态' | PublicProjectStatus> = [
  '全部状态',
  '未开始',
  '报名中',
  '即将截止',
  '已截止',
  '活动中',
  '已结束'
];

export const userStatusOptions: UserProjectStatus[] = [
  '已收藏',
  '准备材料中',
  '已提交',
  '待考核',
  '已通过',
  '未通过',
  '已放弃'
];

export const priorityOptions: PriorityLevel[] = ['高', '中', '低'];

export const documentMaterialChecklistDefinitions: Array<{
  key: DocumentMaterialChecklistKey;
  label: string;
}> = [
  { key: 'cvReady', label: '简历' },
  { key: 'transcriptReady', label: '成绩单' },
  { key: 'rankingProofReady', label: '排名证明' },
  { key: 'recommendationReady', label: '推荐信' },
  { key: 'personalStatementReady', label: '个人陈述' }
];

/**
 * Backwards-compatible name used by the existing web and desktop surfaces.
 * It now intentionally describes document materials only (five files).
 */
export const materialChecklistDefinitions = documentMaterialChecklistDefinitions;

export const applicationColumnPresets: ApplicationColumnPreset[] = [
  {
    key: 'school_name',
    label: '学校',
    description: '一眼识别这个项目属于哪所学校，是整张申请表最基础的定位列。',
    sample: '北京大学',
    required: true
  },
  {
    key: 'department_name',
    label: '学院 / 实验室',
    description: '尽量细化到学院、中心或实验室，避免同校多个项目混淆。',
    sample: '生命科学联合中心（北大方面）',
    required: true
  },
  {
    key: 'project_type',
    label: '项目类型',
    description: '统一使用夏令营、预推免、正式推免三种口径。',
    sample: '夏令营',
    required: true
  },
  {
    key: 'deadline_date',
    label: '截止时间',
    description: '必须精确到日期和时分，后续所有提醒和待办都围绕它生成。',
    sample: '2026-04-13 18:00',
    required: true
  },
  {
    key: 'my_status',
    label: '我的状态',
    description: '替代学生自己 Excel 里最混乱的状态列，用统一状态体系保证可跟踪。',
    sample: '准备材料中',
    required: true
  },
  {
    key: 'materials_progress',
    label: '材料完成度',
    description: '系统根据材料清单自动汇总为百分比，用来生成材料待办。',
    sample: '67%',
    required: true
  },
  {
    key: 'priority_level',
    label: '优先级',
    description: '按高、中、低排序，方便在同一周内明确先做哪些项目。',
    sample: '高',
    required: true
  },
  {
    key: 'custom_reminder_enabled',
    label: '提醒开关',
    description: '决定是否对这个项目开启 7 天、3 天、当天提醒。',
    sample: '开启',
    required: true
  },
  {
    key: 'my_notes',
    label: '个人备注',
    description: '记录导师反馈、策略判断、提交结果等个性化信息。',
    sample: '推荐信周一催老师，周二前提交',
    required: false
  }
];

export const statusDefinitions: StatusDefinition[] = [
  {
    label: '已收藏',
    meaning: '这个项目值得跟踪，但你还没开始正式准备材料。',
    nextAction: '先看材料要求，把关键文档列进待办。'
  },
  {
    label: '准备材料中',
    meaning: '已经确认要报，正在补简历、成绩单、推荐信等材料。',
    nextAction: '优先补齐未完成材料，并检查截止时间。'
  },
  {
    label: '已提交',
    meaning: '材料已经提交，后续关注面试、入营和补充材料通知。',
    nextAction: '等待结果，同时留意邮件和官网更新。'
  },
  {
    label: '待考核',
    meaning: '已经进入笔试、面试、入营确认等后续流程。',
    nextAction: '确认时间安排，处理面试和确认事项。'
  },
  {
    label: '已通过',
    meaning: '已经拿到正向结果，可以作为志愿管理的重要备份。',
    nextAction: '及时记录结果和后续确认节点。'
  },
  {
    label: '未通过',
    meaning: '该项目已结束，不再占用当前申请精力。',
    nextAction: '沉淀经验，转向其他更优先项目。'
  },
  {
    label: '已放弃',
    meaning: '主动放弃该项目，用来避免继续占用待办和提醒位。',
    nextAction: '保留记录即可，不再提醒。'
  }
];

export const guideTips = [
  '项目基础信息帮你快速看清学校、学院、项目阶段、截止时间和完整通知。',
  '个人申请记录由你自己维护，用来把 Excel、备忘录和聊天记录里的进度集中到一起。',
  '整理与变更信息用于提醒你关注重要调整，提交前仍建议再次确认学校页面和报名系统。'
];

export const fieldGuideItems: FieldGuideItem[] = [
  {
    key: 'school_name',
    label: '学校名称',
    category: '项目基础信息',
    description: '项目所属学校，是所有筛选与统计的第一层维度。',
    example: '北京大学'
  },
  {
    key: 'department_name',
    label: '学院 / 系 / 实验室',
    category: '项目基础信息',
    description: '尽量定位到学院、中心或实验室层级，避免同校不同项目混淆。',
    example: '生命科学联合中心（北大方面）'
  },
  {
    key: 'project_type',
    label: '项目类型',
    category: '项目基础信息',
    description: '统一使用夏令营、预推免、正式推免三类口径。',
    example: '预推免'
  },
  {
    key: 'discipline',
    label: '学科方向',
    category: '项目基础信息',
    description: '用于快速筛掉不相关项目，也方便后续做方向聚合。',
    example: '人工智能'
  },
  {
    key: 'deadline_date',
    label: '截止时间',
    category: '项目基础信息',
    description: '建议精确到日和时分，这样网站才能做 7 天、3 天、当天提醒。',
    example: '2026-04-13 18:00'
  },
  {
    key: 'materials_required',
    label: '材料要求',
    category: '项目基础信息',
    description: '把原通知里的材料要求拆成列表，便于学生逐项勾选完成。',
    example: '简历、成绩单、推荐信、个人陈述'
  },
  {
    key: 'apply_link',
    label: '完整通知链接',
    category: '项目基础信息',
    description: '无论网站怎么结构化，最终都要保留学校页面或报名入口，避免信息失真。',
    example: 'https://mp.weixin.qq.com/...'
  },
  {
    key: 'my_status',
    label: '我的状态',
    category: '个人申请记录',
    description: '记录你当前对这个项目的推进阶段，替代原来 Excel 里的手填状态列。',
    example: '准备材料中'
  },
  {
    key: 'priority_level',
    label: '优先级',
    category: '个人申请记录',
    description: '用高、中、低表达当周处理顺序，避免所有项目一起堆着看。',
    example: '高'
  },
  {
    key: 'materials_progress',
    label: '材料完成度',
    category: '个人申请记录',
    description: '系统根据材料勾选自动汇总为百分比，方便生成待办。',
    example: '67%'
  },
  {
    key: 'recommendation_ready',
    label: '推荐信是否完成',
    category: '个人申请记录',
    description: '推荐信往往最容易拖延，拆成单独字段后提醒会更准确。',
    example: 'false'
  },
  {
    key: 'contact_supervisor_done',
    label: '是否联系导师',
    category: '个人申请记录',
    description: '对于强调导师联系的项目，单独做成字段比塞进备注更有用。',
    example: 'true'
  },
  {
    key: 'my_notes',
    label: '个人备注',
    category: '个人申请记录',
    description: '记录导师反馈、提交感受、面试安排和个人判断。',
    example: '周二前催老师出推荐信'
  },
  {
    key: 'source_status',
    label: '整理状态',
    category: '整理与变更信息',
    description: '提示这条通知是否已经完成关键字段整理，方便你判断是否需要进一步核对。',
    example: '关键字段已整理'
  },
  {
    key: 'last_checked_at',
    label: '最近更新时间',
    category: '整理与变更信息',
    description: '显示这条通知最近一次整理或更新的时间。',
    example: '2026-04-11 10:30'
  },
  {
    key: 'change_log',
    label: '变更记录',
    category: '整理与变更信息',
    description: '记录截止时间、材料要求、活动时间等变化，方便学生判断是否需要补操作。',
    example: '补充科研经历说明字段'
  }
];
