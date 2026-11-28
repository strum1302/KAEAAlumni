import { useEffect, useRef, useState } from 'react'
import { useParams, useNavigate, Link, Navigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { format } from 'date-fns'
import toast from 'react-hot-toast'
import { articlesApi } from '../api'
import { useAuthStore } from '../store/authStore'
import { fileToResizedDataUrl } from '../utils/image'
import { useTableEditing, TableInsertButton } from '../components/common/TableTools'
import MembersOnlyBadge from '../components/common/MembersOnlyBadge'
import Pagination from '../components/common/Pagination'
import SubPageBanner from '../components/SubPageBanner'
import type { ArticleCategory, ArticleList, PagedResult } from '../types'
import { displayAuthorName } from '../utils/author'

type TabKey = ArticleCategory | 'ALL'

const TABS: { key: TabKey; label: string }[] = [
  { key: 'ALL', label: '전체' },
  { key: 'NOTICE', label: '공지사항' },
  { key: 'STORY', label: '우리 이야기' },
  { key: 'FREE', label: '자유게시판' },
  { key: 'FELLOWSHIP', label: '미중서부 후원' },
]

// "전체" 탭에서 각 글이 어느 게시판 글인지 보여주기 위한 카테고리 라벨.
const CATEGORY_LABELS: Record<ArticleCategory, string> = {
  NOTICE: '공지사항', STORY: '우리 이야기', FREE: '자유게시판', FELLOWSHIP: '미중서부 후원', HISTORY: '연혁',
}

// 비회원(로그인 안 한 방문자)은 공지사항과 자유게시판만 볼 수 있습니다.
const GUEST_TABS: TabKey[] = ['NOTICE', 'FREE']

const PAGE_SIZE = 15

export default function CommunityPage() {
  const { category = 'all' } = useParams<{ category: string }>()
  const navigate = useNavigate()
  const { isAuthenticated, member } = useAuthStore()
  const [showWrite, setShowWrite] = useState(false)
  const [form, setForm] = useState({ title: '', content: '', membersOnly: false })
  const [page, setPage] = useState(1)
  const [insertingImage, setInsertingImage] = useState(false)
  const contentRef = useRef<HTMLTextAreaElement>(null)
  const activeCategory = category.toUpperCase() as TabKey
  const visibleTabs = isAuthenticated ? TABS : TABS.filter((t) => GUEST_TABS.includes(t.key))
  const guestBlocked = !isAuthenticated && !GUEST_TABS.includes(activeCategory)

  const canWriteNotice = member?.role === 'OFFICER' || member?.role === 'ADMIN'
  const canWrite = activeCategory === 'ALL'
    ? false
    : (activeCategory === 'STORY' || activeCategory === 'FREE') ? isAuthenticated : canWriteNotice

  // "회원 전용" 옵션은 비회원도 볼 수 있는 게시판(공지사항/자유게시판)에서만 의미가 있습니다.
  const canSetMembersOnly = activeCategory === 'NOTICE' || activeCategory === 'FREE'

  useEffect(() => setPage(1), [activeCategory])

  const { data, refetch } = useQuery({
    queryKey: ['articles', activeCategory, page],
    queryFn: async () => (await articlesApi.getList({
      category: activeCategory === 'ALL' ? undefined : activeCategory, page, pageSize: PAGE_SIZE,
    })).data as PagedResult<ArticleList>,
    enabled: !guestBlocked,
  })

  // 엑셀 표 붙여넣기 자동 변환 + "표 삽입" 버튼
  const { onPaste: onContentPaste, insertTable } = useTableEditing(
    contentRef, form.content, (content) => setForm((f) => ({ ...f, content })))

  // 커서 위치에 사진을 삽입합니다. 본문 텍스트 안에 [[img:...]] 마커로 끼워 넣고,
  // 상세 페이지에서는 이 마커를 실제 사진으로 바꿔서 보여줍니다.
  const insertImage = async (file: File) => {
    setInsertingImage(true)
    try {
      const dataUrl = await fileToResizedDataUrl(file, 800, 800, 0.75)
      const marker = `\n[[img:${dataUrl}]]\n`
      const el = contentRef.current
      const pos = el?.selectionStart ?? form.content.length
      const newContent = form.content.slice(0, pos) + marker + form.content.slice(pos)
      setForm((f) => ({ ...f, content: newContent }))
      requestAnimationFrame(() => {
        const newPos = pos + marker.length
        el?.focus()
        el?.setSelectionRange(newPos, newPos)
      })
    } catch (err: any) {
      toast.error(err?.message || '사진 삽입에 실패했습니다.')
    } finally {
      setInsertingImage(false)
    }
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (activeCategory === 'ALL') return
    try {
      // 작성자는 이름만 저장·표시합니다 (예전 글의 "(입학연도 학과)"는 displayAuthorName에서 잘라냄).
      const authorName = member ? member.name : '익명'
      await articlesApi.create({
        category: activeCategory, title: form.title, content: form.content, authorName,
        membersOnly: canSetMembersOnly && form.membersOnly,
      })
      toast.success('등록되었습니다.')
      setShowWrite(false)
      setForm({ title: '', content: '', membersOnly: false })
      refetch()
    } catch (err: any) {
      toast.error(err?.response?.data?.message || '등록에 실패했습니다.')
    }
  }

  // 비회원이 회원 전용 게시판(전체/우리 이야기/후원 등) 주소로 들어오면 공지사항으로 보냅니다.
  if (guestBlocked) return <Navigate to="/community/notice" replace />

  return (
    <div>
      <SubPageBanner
        image="/images/hero-wide/hero-wide-06.jpg"
        position="bottom"
        title="게시판"
        subtitle="공지사항 및 미중서부 교우 소식"
      />

      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <div className="flex gap-2">
          {visibleTabs.map((t) => (
            <button key={t.key} onClick={() => navigate(`/community/${t.key.toLowerCase()}`)}
              className={`px-4 py-1.5 text-sm rounded-full font-medium ${
                activeCategory === t.key ? 'bg-crimson text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
              }`}>
              {t.label}
            </button>
          ))}
        </div>
        {canWrite && (
          <button onClick={() => setShowWrite(!showWrite)}
            className="text-sm text-crimson font-medium border border-crimson rounded-lg px-3 py-1.5 hover:bg-crimson-50">
            {showWrite ? '취소' : '+ 새 글 작성'}
          </button>
        )}
      </div>

      {!isAuthenticated && (
        <p className="text-xs text-gray-500 bg-gray-50 border border-gray-200 rounded-lg px-4 py-2.5 mb-4">
          우리 이야기·미중서부 후원 등 다른 게시판은 회원 전용입니다.{' '}
          <Link to="/login" className="text-crimson font-medium hover:underline">로그인</Link>
          {' '}또는{' '}
          <Link to="/join" className="text-crimson font-medium hover:underline">신입 교우 등록</Link>
          {' '}후 이용해 주세요.
        </p>
      )}

      {showWrite && (
        <form onSubmit={submit} className="bg-white border border-gray-200 rounded-xl shadow-sm p-5 mb-6 space-y-3">
          <input required placeholder="제목" value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
            className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm" />
          <div className="flex items-center gap-2">
            <label className={`text-xs font-medium border border-crimson text-crimson rounded-lg px-3 py-1.5 hover:bg-crimson-50 cursor-pointer ${insertingImage ? 'opacity-50 pointer-events-none' : ''}`}>
              {insertingImage ? '처리 중...' : '+ 사진 삽입'}
              <input type="file" accept="image/*" className="hidden" disabled={insertingImage}
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  if (file) insertImage(file)
                  e.target.value = ''
                }} />
            </label>
            <TableInsertButton onInsert={insertTable} />
            <span className="text-xs text-gray-400">커서 위치에 삽입됩니다. 엑셀 표를 복사해 붙여넣으면 자동으로 표가 됩니다.</span>
          </div>
          <textarea ref={contentRef} required rows={8} placeholder="내용" value={form.content}
            onChange={(e) => setForm({ ...form, content: e.target.value })}
            onPaste={onContentPaste}
            className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm" />
          {canSetMembersOnly && (
            <label className="flex items-center gap-2 text-sm text-gray-700">
              <input type="checkbox" checked={form.membersOnly}
                onChange={(e) => setForm({ ...form, membersOnly: e.target.checked })} />
              회원 전용 <span className="text-xs text-gray-400">(비회원에게는 제목만 보이고, 내용은 로그인해야 볼 수 있습니다)</span>
            </label>
          )}
          <button type="submit" className="bg-crimson text-white text-sm font-medium px-4 py-2 rounded-lg hover:bg-crimson-800">
            등록
          </button>
        </form>
      )}

      <ul className="divide-y divide-gray-100 bg-white rounded-xl border border-gray-200 shadow-sm">
        {data?.items.map((a) => (
          <li key={a.id}>
            <Link to={`/community/${category}/${a.id}`}
              className="flex items-center justify-between gap-3 px-4 py-3 text-sm text-gray-700 hover:bg-crimson-50">
              <span className="truncate flex items-center gap-2">
                {activeCategory === 'ALL' && (
                  <span className="text-[10px] font-semibold text-crimson bg-crimson-50 rounded px-1.5 py-0.5 shrink-0">
                    {CATEGORY_LABELS[a.category]}
                  </span>
                )}
                {a.membersOnly && <MembersOnlyBadge />}
                <span className="truncate">{a.title}</span>
              </span>
              <span className="flex items-center gap-1.5 text-xs text-gray-400 shrink-0">
                <span className="whitespace-nowrap">{displayAuthorName(a.authorName)} · {format(new Date(a.createdAt), 'yyyy.MM.dd')}</span>
                <span className="px-1.5 py-0.5 rounded-full bg-gray-100 text-gray-500 text-[10px] font-medium">
                  조회 {a.viewCount}
                </span>
                {(a.category === 'FREE' || a.category === 'STORY') && (
                  <>
                    <span className="px-1.5 py-0.5 rounded-full bg-gray-100 text-gray-500 text-[10px] font-medium">
                      댓글 {a.commentCount}
                    </span>
                    <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-medium ${
                      a.likeCount > 0 ? 'bg-crimson-50 text-crimson' : 'bg-gray-100 text-gray-500'
                    }`}>
                      ♥ {a.likeCount}
                    </span>
                  </>
                )}
              </span>
            </Link>
          </li>
        ))}
        {!data?.items.length && <li className="px-4 py-6 text-sm text-gray-400 text-center">등록된 글이 없습니다.</li>}
      </ul>

      <Pagination page={page} totalPages={data?.totalPages ?? 1} onChange={setPage} />
    </div>
  )
}
