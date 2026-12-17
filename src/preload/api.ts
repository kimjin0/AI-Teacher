import type {
  AiResult, AiStatus, AiUsage, ContrastIn, ContrastOut, DrillIn, DrillOut, GenerateIn, GenerateOut, GradeIn, GradeOut, ModelId, ReviewIn,
  ReviewOut
} from '../ai/schemas'

export type Collection = 'attempts' | 'sessions' | 'overrides' | 'sentences'

export interface Api {
  /** 개발 1단계에서 이 기기의 파일에 쌓인 기록. 읽기만 한다. Firestore로 옮길 때 쓴다. */
  store: {
    list(name: Collection): Promise<unknown[]>
  }
  /** AI. 호출은 메인 프로세스가 한다. 키는 넣을 수만 있고 다시 읽을 수 없다. */
  ai: {
    status(): Promise<AiStatus>
    setKey(key: string): Promise<AiResult<AiStatus>>
    clearKey(): Promise<AiStatus>
    setModel(model: ModelId): Promise<AiStatus>
    usage(): Promise<AiUsage>
    grade(input: GradeIn): Promise<AiResult<GradeOut>>
    generate(input: GenerateIn): Promise<AiResult<GenerateOut>>
    contrast(input: ContrastIn): Promise<AiResult<ContrastOut>>
    review(input: ReviewIn): Promise<AiResult<ReviewOut>>
    drill(input: DrillIn): Promise<AiResult<DrillOut>>
  }
}
