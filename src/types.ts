export interface SourceContext {
  fileName: string           // resolved original filename
  lines: string[]            // the actual source lines
  errorLine: number          // 1-based line number in the file
  startLine: number          // first line of the snippet
  isMinified: boolean        // true if source map was used
  originalFile: string | null // original path from source map
  fullSource: string | null
}

export interface ErrorPayload {
  id: string
  type: 'js_error' | 'promise_rejection' | 'network_error'
  message: string
  stack: string | null
  source: string | null
  line: number | null
  column: number | null
  timestamp: number
  pageUrl: string
  framework: string | null
  sourceContext: SourceContext | null   // ← new
}

export interface GroupedError {
  payload: ErrorPayload
  count: number
  firstSeen: number
}

export interface AIExplanation {
  what: string
  why: string
  fix: string
}

// Individual metric result
export interface MetricResult {
  name: string
  score: number          // 0–10
  status: 'good' | 'warning' | 'critical'
  summary: string
  details: string
}

// Full analysis result
export interface AnalysisResult {
  fileName: string
  codeQuality: MetricResult[]       // Readability, Maintainability, Complexity,
                                    // Performance, Test coverage, Error handling,
                                    // Input validation
  vulnerabilities: MetricResult[]   // XSS safety, Injection safety,
                                    // Dependency vulnerabilities, Secret exposure,
                                    // Auth/authz correctness, Secure data handling
  analyzedAt: number
}

// Review comment from architect
export interface ReviewComment {
  line: number | null
  severity: 'info' | 'suggestion' | 'warning' | 'critical'
  category: string
  comment: string
  suggestion: string | null   // code suggestion if applicable
}

export interface ReviewResult {
  fileName: string
  summary: string
  comments: ReviewComment[]
  reviewedAt: number
}

export type MessageType =
  | { kind: 'ERROR_CAPTURED'; payload: ErrorPayload }
  | { kind: 'PANEL_READY'; tabId?: number }           // ← added tabId
  | { kind: 'ERRORS_FETCHED'; errors: ErrorPayload[] }
  | { kind: 'AI_REQUEST'; errorId: string; payload: ErrorPayload }
  | { kind: 'AI_CHUNK'; errorId: string; chunk: string }
  | { kind: 'AI_DONE'; errorId: string; explanation: AIExplanation }
  | { kind: 'AI_ERROR'; errorId: string; message: string }
  | { kind: 'DEVTOOLS_OPENED'; tabId: number }       
  | { kind: 'SOURCE_ENRICHED'; errorId: string; sourceContext: SourceContext }
  | { kind: 'AI_REQUEST'; errorId: string; payload: ErrorPayload; sourceContext: SourceContext | null }
  | { kind: 'GOD_ANALYSE'; fileUrl: string; fileName: string; source: string }
  | { kind: 'GOD_REVIEW';  fileUrl: string; fileName: string; source: string }
  | { kind: 'GOD_CHUNK';   mode: 'analyse' | 'review'; chunk: string }
  | { kind: 'GOD_ANALYSE_DONE'; result: AnalysisResult }
  | { kind: 'GOD_REVIEW_DONE';  result: ReviewResult }
  | { kind: 'GOD_ERROR'; message: string }
  | { kind: 'GET_RESOURCES' }
  | { kind: 'RESOURCES_LIST'; files: Array<{ url: string }> }