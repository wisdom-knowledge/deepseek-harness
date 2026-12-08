/** Launch-form copy for the Chinese expert edition. */
import type { ExpertGateIssue } from './welcome-api.ts'

/** Expert question and claimant labels, actions and recovery instructions. */
export const expertMessages = {
  brand: '智能知识', heading: '专家出题助手', testHeading: '专家出题助手（测试）',
  claimPrefix: '请先前往', projectsLink: '一面千识项目页', claimSuffix: '领取题目并获取uuid',
  uuid: '题目 UUID', uuidPlaceholder: '从千识领题链接复制 UUID',
  talent: '一面千识 ID', talentPlaceholder: '输入本人的数字 ID',
  submit: '开启对话', busy: '正在校验…',
  modelConfigUnavailable: '无法读取专家模型配置。请检查网络后重试，若仍失败请联系项目运营。',
  issues: {
    model_key: '领题资格已通过，但项目服务未返回有效的 TrueSOTA 模型凭证。请联系项目运营。',
    uuid: '找不到这道题。请从千识领题链接重新复制完整的 UUID',
    talent: '请填写本人的一面千识 ID，只输入大于零的整数',
    unassigned: '这道题还没有分配给专家。请先在千识确认认领，再回来重试',
    binding: '这道题当前未绑定到这个 ID。请核对本人的一面千识 ID 和领题链接',
    project: '这道题属于其他项目。请从本项目的领题链接复制 UUID，再试一次',
    rejected: '这道题已被拒绝。请查看千识审核结果，如有疑问可联系项目运营',
    approved: '这道题已审核通过。要开始下一道题，请输入新题目的 UUID',
    network: '暂时连不上项目服务。请检查网络后重试',
    service_unavailable: '项目服务暂时无法完成模型凭证领取（HTTP 503）。请稍后重试，若持续出现请联系运营。',
    inventory: '暂无可用的模型 Key。请联系项目运营补充后重试',
    key_conflict: '这道题的模型 Key 无法确认。请联系项目运营核对分配记录',
    identity: '无法确认当前登录身份。请核对一面千识 ID 并重新认证',
    response: '暂时无法确认题目信息。请稍后重试，若仍有问题请联系项目运营',
    workspace: '暂时无法打开对话。请重试',
  } satisfies Record<ExpertGateIssue, string>,
}
