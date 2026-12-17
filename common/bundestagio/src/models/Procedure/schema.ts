import { Schema, Document as MDocument, SchemaTimestampsConfig } from 'mongoose';
import mongoosastic from 'mongoosastic';

import ProcessFlow, { IProcessFlow } from './Procedure/ProcessFlow';
import Document, { IDocument } from './Procedure/Document';
import PartyVotes, { IPartyVotes } from './Procedure/PartyVotes';
import PlenumSchema from './Procedure/Plenum';

enum VotingDocument {
  MainDocument = 'mainDocument',
  RecommendedDecision = 'recommendedDecision',
}

export interface IProcedure extends MDocument, SchemaTimestampsConfig {
  procedureId: string;
  type: string;
  period: number;
  title: string;
  currentStatus?: string;
  signature?: string;
  gestOrderNumber?: string;
  approvalRequired?: string[];
  euDocNr?: string;
  abstract?: string;
  promulgation?: string[];
  legalValidity?: string[];
  tags?: string[];
  subjectGroups?: string[];
  importantDocuments: IDocument[];
  history: IProcessFlow[];
  voteDate: Date;
  voteEnd: Date;
  customData?: {
    title?: string;
    voteResults: {
      yes: number;
      no: number;
      abstination: number;
      notVoted: number;
      decisionText: string;
      votingDocument: VotingDocument;
      votingRecommendation: boolean;
      partyVotes: IPartyVotes[];
    };
    /**
     * Named poll assigned by hand in the admin (bundestag.de/parlament/plenum/abstimmung/abstimmung?id=<webId>).
     * It makes the procedure a named vote; the named poll import takes the result from this poll and
     * never assigns another one automatically.
     */
    namedPoll?: {
      webId?: string | null;
      setAt?: Date | null;
      /** last time the named poll import wrote voteResults from this poll */
      importedAt?: Date | null;
      /**
       * "Ergebnis umdrehen" set by an editor for this poll. Unset: the import decides by the poll
       * title ("Ablehnung …" is swapped). Other fields, e.g. voteResults.votingDocument from a hand
       * entry or an earlier poll, never decide the direction of a poll assigned by hand.
       */
      swap?: boolean | null;
    };
    /**
     * Vote dates an editor removed in the admin as wrong. The conference week import only sets a
     * vote date at least one day after all of them; undo puts back the latest one.
     */
    clearedVoteDates?: Date[] | null;
    /**
     * Last time an editor removed a wrong result in the admin. sync-procedures then removes the
     * result in the app too, as long as no new one is entered.
     */
    voteResultsRemovedAt?: Date | null;
    /** removed results with the time of removal, to put one back by hand after a mistake */
    removedVoteResults?: (NonNullable<IProcedure['customData']>['voteResults'] & { removedAt: Date })[] | null;
  };
}

const ProcedureSchema = new Schema(
  {
    procedureId: {
      type: String,
      index: { unique: true },
      es_indexed: true,
      es_type: 'text',
    },
    type: {
      type: String,
      required: true,
      es_indexed: true,
      es_type: 'text',
    },
    period: {
      type: Number,
      required: true,
      es_indexed: true,
      es_type: 'integer',
    },
    title: {
      type: String,
      required: true,
      es_indexed: true,
      es_type: 'text',
      analyzer: 'german',
      es_fields: {
        completion: {
          type: 'completion',
        },
        autocomplete: {
          type: 'keyword',
          index: true,
        },
      },
    },
    initiative: [String],
    currentStatus: String,
    signature: String,
    gestOrderNumber: String,
    approvalRequired: [String],
    euDocNr: String,
    abstract: {
      type: String,
      es_indexed: true,
      es_type: 'text',
      analyzer: 'german',
    },
    promulgation: [String],
    legalValidity: [String],
    tags: [
      {
        type: String,
        es_indexed: true,
        es_type: 'text',
        analyzer: 'german',
      },
    ],
    subjectGroups: [
      {
        type: String,
        es_indexed: true,
        es_type: 'text',
        analyzer: 'german',
      },
    ],
    importantDocuments: [Document],
    plenums: [PlenumSchema],
    history: {
      type: [ProcessFlow],
      default: undefined,
      es_indexed: false,
      es_include_in_parent: true,
    },
    voteDate: Date,
    voteEnd: Date,
    customData: {
      title: {
        type: String,
        es_indexed: false,
      },
      voteResults: {
        yes: Number,
        no: Number,
        abstination: Number,
        notVoted: Number,
        decisionText: { type: String, es_indexed: false },
        votingDocument: {
          type: String,
          enum: ['mainDocument', 'recommendedDecision'],
        },
        votingRecommendation: Boolean,
        partyVotes: {
          type: [PartyVotes],
          es_indexed: false,
          es_include_in_parent: true,
        },
      },
      namedPoll: {
        webId: { type: String, es_indexed: false },
        setAt: { type: Date, es_indexed: false },
        importedAt: { type: Date, es_indexed: false },
        swap: { type: Boolean, es_indexed: false },
      },
      clearedVoteDates: { type: [Date], default: undefined, es_indexed: false },
      voteResultsRemovedAt: { type: Date, es_indexed: false },
      removedVoteResults: { type: [Schema.Types.Mixed], default: undefined, es_indexed: false },
    },
  },
  { timestamps: true },
);

ProcedureSchema.index({
  'importantDocuments.url': 1,
  'importantDocuments.type': 1,
});

// the named poll import looks up a hand-assigned procedure for every poll it reads;
// a poll belongs to one procedure at most
ProcedureSchema.index(
  { 'customData.namedPoll.webId': 1 },
  { unique: true, partialFilterExpression: { 'customData.namedPoll.webId': { $type: 'string' } } },
);

// https://github.com/demokratie-live/democracy-client/issues/1340
// ProcedureSchema.plugin(diffHistory.plugin, { omit: ["updatedAt"] });
ProcedureSchema.plugin(mongoosastic, { host: process.env.ELASTICSEARCH_URL });

export default ProcedureSchema;
