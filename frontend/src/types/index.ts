/**
 * index.ts — Type barrel export
 *
 * Single import path for all types in the application:
 *   import { GeneratedScript, UserSubmission } from "@/types"
 *
 * Never import directly from individual type files outside of src/types/.
 * Add new type files here as they are created.
 */

export type {
  // Primitive unions
  InputMethod,
  NewsCategory,
  ScriptTone,
  AnchorFormat,
  ScriptLanguage,
  ScriptDuration,
  AudienceScope,
  SpeakerGender,
  // Input shapes
  TextInput,
  VoiceInput,
  DocumentInput,
  TemplateInput,
  IdeaInput,
  RawUserInput,
  // Submission
  ScriptPreferences,
  UserSubmission,
} from "./input.types";

export type {
  // Q&A primitives
  QuestionCategory,
  // Q&A objects
  QAQuestion,
  QAAnswer,
  QASkippedQuestion,
  QASession,
  QASessionSummary,
} from "./qa.types";

export type {
  // Pipeline internals
  Quote,
  SOTCue,
  ExtractedStoryData,
  MasterPrompt,
  PipelineStage,
  PipelineErrorCode,
  PipelineError,
  PipelineResult,
} from "./pipeline.types";

export type {
  // Clip & timeline
  ClipType,
  ClipConfig,
  TimelineSegmentType,
  TimelineSegment,
  Timeline,
  // Script structure
  ScriptSegmentType,
  ScriptSegment,
  GeneratedScript,
  TTSPauseBreakdown,
  TTSMetadata,
  ScriptRevisionRequest,
  ExportFormat,
  ExportRequest,
} from "./script.types";

export type {
  // Integration contracts (public API surface — v1 stable)
  NewsForgeInput,
  NewsForgeScriptOutput,
  SpeechGenerationInput,
  NewsForgeApiResponse,
} from "./integration.types";

export type {
  // API contracts
  ApiResponse,
  ApiError,
  TranscribeAudioRequest,
  TranscribeAudioResponse,
  ParseDocumentRequest,
  ParseDocumentResponse,
  GenerateScriptRequest,
  GenerateScriptResponse,
  ReviseScriptRequest,
  ReviseScriptResponse,
  GetQuestionsRequest,
  GetQuestionsResponse,
  InsertClipsRequest,
  InsertClipsResponse,
  ExportScriptRequest,
  ExportScriptResponse,
} from "./api.types";

