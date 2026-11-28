// 게시판/댓글 작성자 표시용: 이름만 보여준다.
// 예전 글은 "홍길동 (1985 법학과)" 형태로 저장돼 있으므로 끝의 "(입학연도 학과)" 부분을 잘라낸다.
export function displayAuthorName(authorName: string | null | undefined): string {
  if (!authorName) return ''
  return authorName.replace(/\s*\(\s*\d{2,4}[^)]*\)\s*$/, '').trim() || authorName
}
