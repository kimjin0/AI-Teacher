/** 한글 입력 중(조합 중)의 Enter는 확인으로 처리하지 않는다. */
export function isComposing(e: KeyboardEvent): boolean {
  return e.isComposing || e.keyCode === 229
}

/** 글을 쓰는 칸에서 난 키인가 */
export function fromInput(e: KeyboardEvent): boolean {
  const t = e.target
  return t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement
}
