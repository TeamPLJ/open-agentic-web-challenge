import { record, serviceAt, type Service } from '../common.ts'
import type { Eligible, HarmType } from '../../desk/eligibility/check-eligibility.ts'
import type { DraftTarget } from '../../desk/selection/select-draft-target.ts'

export type Category = HarmType
export const services = Object.freeze({ F1: 'PROFILE', F2: 'PROFILE', I1: 'PHOTO', I2: 'PHOTO', Y1: 'VIDEO' } as const)
export type Form = keyof typeof services
export type Plan = { formId: Form; common: string[]; local: string[] }
type Result = Plan | { state: 'GUIDANCE' }

export function formId(x: unknown): x is Form {
  return typeof x === 'string' && Object.hasOwn(services, x)
}
export function category(x: unknown): x is Category {
  return x === 'NCII' || x === 'SYNTHETIC' || x === 'IMPERSONATION'
}

// One table for choosing a form and checking its reason again at draft time.
const forms: Record<Service, Partial<Record<Category, Form>>> = {
  PROFILE: { NCII: 'F1', SYNTHETIC: 'F1', IMPERSONATION: 'F2' },
  PHOTO: { NCII: 'I1', SYNTHETIC: 'I1', IMPERSONATION: 'I2' },
  VIDEO: { NCII: 'Y1', SYNTHETIC: 'Y1' },
}

export function supports(form: Form, reason: unknown): reason is Category {
  return formId(form) && category(reason) && forms[services[form]][reason] === form
}

function fields(formId: Form, type: Category): Plan {
  switch (formId) {
    case 'F1':
      return { formId, common: ['capacity', 'kind', 'consent'], local: ['ageAtCreation'] }
    case 'F2':
      return { formId, common: [], local: ['displayName', 'profile', 'capacity'] }
    case 'I1':
      return { formId, common: [], local: ['subject', 'relationship', 'position'] }
    case 'I2':
      return { formId, common: [], local: ['profile', 'userName', 'capacity'] }
    case 'Y1':
      return {
        formId,
        common: ['capacity', 'description'],
        local: ['position', 'medium', ...(type === 'SYNTHETIC' ? ['change'] : []), 'timeRange'],
      }
  }
}

// P07 checks supports first. Never supply a question list for an unsupported pair.
export function required(formId: Form, type: Category): string[] {
  if (!supports(formId, type)) throw new RangeError('Unsupported form and reason')
  const { common, local } = fields(formId, type)
  return [...common, ...local]
}

/** #39 standalone rules. The caller supplies the checked facts, never a model's assertion of eligibility. */
export function solve(x: unknown): Result {
  const stop = { state: 'GUIDANCE' } as const
  if (!record(x) || !['subject', 'region', 'site', 'service', 'type', 'qualified'].every(k => Object.hasOwn(x, k)))
    return stop
  const { subject, region, site, service, type, qualified } = x
  if (subject !== 'SELF_ADULT' || (region !== 'US' && region !== 'KR') || qualified !== true ||
      !serviceAt(site, service) || !category(type)) return stop
  const id = forms[service][type]
  if (!id || (id === 'F1' && (region !== 'US' || !Object.hasOwn(x, 'intimate') || x.intimate !== true))) return stop
  return fields(id, type)
}

/** Only after D02 and D10 succeeded. The caller checks the active person, grant and current evidence. */
export function selectForm(eligible: Eligible, target: DraftTarget): Result {
  if (eligible.region !== 'US' || eligible.caseId !== target.caseId || target.purpose !== 'REPORT' ||
      !Array.isArray(eligible.types) || !eligible.types.includes(target.type)) return { state: 'GUIDANCE' }
  const { subject, region, intimate } = eligible
  const { site, service, type, qualified } = target
  return solve({ subject, region, intimate, site, service, type, qualified })
}
