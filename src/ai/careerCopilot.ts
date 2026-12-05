import type { CopilotMessage, CopilotResponse, StudentSnapshot } from '../career/types';
import { CAREER_ROLES } from '../career/data/roles';
import { allCanonicalSkills, canonicalSkill } from '../career/data/skills';
import { answerLocally } from '../career/engine/copilotLocal';
import { requestAiJson, toOutcome, type AiOutcome } from './aiService';
import { copilotPrompt } from './prompts';
import { extractJson, validateCopilot } from './validators';

export interface CareerRoleSuggestion {
  roleId: string;
  reason: string;
}

export interface CareerRoleContext {
  goal?: string;
  industries?: string[];
  experienceLevel?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export async function suggestCareerRole(
  skills: string[],
  interests: string[],
  context: CareerRoleContext = {},
): Promise<AiOutcome<CareerRoleSuggestion>> {
  const roleScore = (role: typeof CAREER_ROLES[number]) => {
    const skillScore = role.skills.filter(required =>
      skills.some(skill => (canonicalSkill(skill) ?? skill).toLowerCase() === required.skill.toLowerCase()),
    ).length;
    const profileSignals = [...interests, ...(context.industries ?? []), context.goal ?? ''].filter(Boolean);
    const interestScore = profileSignals.filter(interest =>
      [role.title, role.summary, ...role.industries].some(text =>
        text.toLowerCase().includes(interest.toLowerCase()) ||
        interest.toLowerCase().includes(text.toLowerCase()),
      ),
    ).length;
    return skillScore * 2 + interestScore;
  };
  const fallbackRole = [...CAREER_ROLES].sort((a, b) => roleScore(b) - roleScore(a))[0];
  const fallback: CareerRoleSuggestion = {
    roleId: fallbackRole.id,
    reason: 'Best match for the skills and interests in your profile.',
  };
  const roleIds = new Set(CAREER_ROLES.map(role => role.id));

  const result = await requestAiJson<CareerRoleSuggestion>({
    task: 'careerRole',
    system: 'Choose the best fitting target career from the supplied roles. Return JSON with roleId and a short reason. Never invent a role id.',
    prompt: JSON.stringify({
      skills,
      interests,
      careerContext: context,
      roles: CAREER_ROLES.map(({ id, title, summary, industries, skills: roleSkills }) => ({
        id,
        title,
        summary,
        industries,
        skills: roleSkills.map(skill => skill.skill),
      })),
    }),
    parse: extractJson,
    validate: raw => {
      if (!isRecord(raw) || typeof raw.roleId !== 'string' || !roleIds.has(raw.roleId)) return null;
      return {
        roleId: raw.roleId,
        reason: typeof raw.reason === 'string' && raw.reason.trim()
          ? raw.reason.trim().slice(0, 240)
          : fallback.reason,
      };
    },
  });
  return toOutcome(result, fallback);
}

/** Answer a student question. Always resolves with a usable, grounded response. */
export async function generateCareerRecommendation(
  snap: StudentSnapshot,
  question: string,
  opts: { fresh?: boolean; thread?: CopilotMessage[] } = {},
): Promise<AiOutcome<CopilotResponse>> {
  const fallback = answerLocally(question, snap, opts.thread);
  const guards = {
    opportunityIds: new Set(snap.opportunities.map(o => o.opportunity.id)),
    skills: new Set([...allCanonicalSkills(), ...snap.skills.map(s => s.name)]),
  };
  const { system, prompt, messages } = copilotPrompt(snap, question, opts.thread);
  const result = await requestAiJson<CopilotResponse>({
    task: 'copilot',
    system,
    prompt,
    messages,
    fresh: opts.fresh || Boolean(messages && messages.length > 0),
    parse: extractJson,
    validate: raw => validateCopilot(raw, guards),
  });
  return toOutcome(result, fallback);
}
