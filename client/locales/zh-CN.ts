import fileUi from '../extensions/nocobase-file-component-ui/locales/zh-CN.js';
import type { AppResource } from './en-US.js';
import systemZhCN from './system/zh-CN.js';

const zhCN: AppResource = {
  // The template's own copy; see `./en-US.ts`.
  ...systemZhCN,
  ...fileUi,
  navigation: {
    ...systemZhCN.navigation,
    crmCompanies: '公司',
    crmContacts: '联系人',
    crmOpportunities: '商机',
    crmTasks: '任务',
  },
  crm: {
    actions: '操作',
    actionsFor: '{{name}} 的操作',
    cancel: '取消',
    create: '新建',
    view: '查看',
    edit: '编辑',
    save: '保存',
    failed: '请求失败，请重试。',
    validation: {
      required: '此字段为必填项。',
    },
    companies: {
      title: '公司',
      new: '新建公司',
      name: '名称',
      industry: '行业',
      email: '邮箱',
      phone: '电话',
      website: '网站',
      address: '地址',
    },
    contacts: {
      title: '联系人',
      new: '新建联系人',
      name: '姓名',
      firstName: '姓',
      lastName: '名',
      email: '邮箱',
      phone: '电话',
      jobTitle: '职位',
      company: '公司',
    },
    opportunities: {
      title: '商机',
      new: '新建商机',
      dealTitle: '标题',
      amount: '金额',
      currency: '币种',
      company: '公司',
      contact: '联系人',
      stage: '阶段',
      advance: '推进',
      lose: '输单',
      viewList: '列表',
      viewKanban: '看板',
      kanbanEmpty: '该阶段暂无商机',
      stageMoveBlocked: '该商机无法移动到该阶段。商机只能在销售流程中向前推进，或移动到“已输单”。',
    },
    tasks: {
      title: '任务',
      new: '新建任务',
      subject: '主题',
      description: '描述',
      dueAt: '截止日期',
      status: '状态',
      company: '公司',
      opportunity: '商机',
    },
    stage: {
      new: '新建',
      qualified: '已确认',
      proposal: '提案',
      negotiation: '谈判',
      won: '已赢单',
      lost: '已输单',
    },
    status: {
      open: '待办',
      in_progress: '进行中',
      done: '已完成',
      completed: '已完成',
      cancelled: '已取消',
    },
  },
};

export default zhCN;
