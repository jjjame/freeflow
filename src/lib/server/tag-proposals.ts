import type { TagKind } from '../taxonomy';
import type { DatabaseSslMode } from './config';

export interface RoutineTagProposal {
  id: string;
  routineId: string;
  tagId: string;
  kind: TagKind;
  name: string;
  origin: 'backfill' | 'suggest';
  status: 'pending' | 'applied' | 'dismissed';
  createdAt: string;
  appliedAt: string | null;
  appliedByUserId: string | null;
}

type ListRoutineTagProposals = (
  databaseUrl: string,
  routineId: string,
  databaseSsl?: DatabaseSslMode,
) => Promise<RoutineTagProposal[]>;

type SuggestRoutineTagProposals = (
  databaseUrl: string,
  input: { routineId: string; actorUserId: string },
  databaseSsl?: DatabaseSslMode,
) => Promise<RoutineTagProposal[]>;

type ApplyRoutineTagProposals = (
  databaseUrl: string,
  input: {
    routineId: string;
    expectedVersion: number;
    proposalIds: string[];
    actorUserId: string;
  },
  databaseSsl?: DatabaseSslMode,
) => Promise<RoutineTagProposal[]>;

type DismissRoutineTagProposals = (
  databaseUrl: string,
  input: { routineId: string; proposalIds: string[]; actorUserId: string },
  databaseSsl?: DatabaseSslMode,
) => Promise<RoutineTagProposal[]>;

export const listRoutineTagProposals: ListRoutineTagProposals = async () => {
  throw new Error('Not implemented');
};

export const suggestRoutineTagProposals: SuggestRoutineTagProposals = async () => {
  throw new Error('Not implemented');
};

export const applyRoutineTagProposals: ApplyRoutineTagProposals = async () => {
  throw new Error('Not implemented');
};

export const dismissRoutineTagProposals: DismissRoutineTagProposals = async () => {
  throw new Error('Not implemented');
};
