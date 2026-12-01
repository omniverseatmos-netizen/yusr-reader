import { runAgentV0, reviewEditedProposal, approveProposal } from './agent-v0.mjs';
import { createTeacherAgentAuditLedger } from './teacher-agent-audit.mjs';

/**
 * Single state-transition controller shared by the staging UI and its tests.
 * Deterministic mock only. No model call, backend, or persistent storage.
 */
export function createTeacherAgentController() {
  let current = null;
  let ledgerPromise = createTeacherAgentAuditLedger();

  async function ledger() { return await ledgerPromise; }
  function clone(value) { return value === null ? null : structuredClone(value); }

  return Object.freeze({
    async run(input) {
      current = null;
      try {
        current = runAgentV0(input);
      } catch (error) {
        const log = await ledger();
        await log.append({
          action: 'run_rejected',
          scenarioId: null,
          proposal: null,
          resultState: 'invalid_input',
          reasonCodes: ['invalid_agent_input'],
        });
        throw error;
      }
      const log = await ledger();
      const reasons = [
        ...(current.responseValidation?.errors ?? []).map((item) => item.code),
        ...(current.preflight?.flags ?? []).map((item) => item.code),
      ];
      await log.append({
        action: 'proposal_generated',
        scenarioId: current.avatarId,
        proposal: current.plan,
        proposalRevision: current.revision ?? 0,
        resultState: current.state,
        reasonCodes: reasons,
      });
      return clone(current);
    },
    async revise(proposal) {
      if (!current || !current.plan || !['awaiting_teacher_approval', 'blocked_for_review', 'blocked_invalid_response'].includes(current.state)) {
        throw new Error('proposal_is_not_editable');
      }
      current = reviewEditedProposal({
        avatarId: current.avatarId,
        proposal,
        metrics: current.metrics,
        revision: (current.revision ?? 0) + 1,
      });
      const log = await ledger();
      const reasons = [
        ...(current.responseValidation?.errors ?? []).map((item) => item.code),
        ...(current.preflight?.flags ?? []).map((item) => item.code),
      ];
      await log.append({
        action: 'proposal_revised',
        scenarioId: current.avatarId,
        proposal: current.plan,
        proposalRevision: current.revision ?? 0,
        resultState: current.state,
        reasonCodes: reasons,
      });
      return clone(current);
    },
    async decide(decision) {
      current = approveProposal(current, decision);
      const log = await ledger();
      await log.append({
        action: decision === 'approve' ? 'teacher_approved_for_preview' : 'teacher_rejected',
        scenarioId: current.avatarId,
        proposal: current.plan,
        proposalRevision: current.revision ?? 0,
        resultState: current.state,
        reasonCodes: [],
      });
      return clone(current);
    },
    async reset() {
      if (current) {
        const log = await ledger();
        await log.append({
          action: 'proposal_reset',
          scenarioId: current.avatarId,
          proposal: current.plan,
          proposalRevision: current.revision ?? 0,
          resultState: 'reset',
          reasonCodes: [],
        });
      }
      current = null;
    },
    getCurrent() { return clone(current); },
    async getAudit() { return (await ledger()).snapshot(); },
    async verifyAudit() { return (await ledger()).verify(); },
  });
}
