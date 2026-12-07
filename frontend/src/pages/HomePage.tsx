import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate } from 'react-router-dom'
import { format } from 'date-fns'
import { eventsApi, articlesApi, galleryApi } from '../api'
import { getVideoEmbedUrl, getVideoThumbnail } from '../utils/youtube'
import { getGoogleMapsLink } from '../utils/maps'
import CampusHero from '../components/CampusHero'
import { useAuthStore } from '../store/authStore'
import type { EventList, ArticleList, GalleryItem, PagedResult } from '../types'
import MembersOnlyBadge from '../components/common/MembersOnlyBadge'
import { displayAuthorName } from '../utils/author'

// 히어로에 쓸 캠퍼스 사진 9장 (사계절 + 응원전 분위기가 고루 섞이도록 27장 중 선별).
// 나머지 사진들은 public/images/hero/에 그대로 남아있으니, 나중에 갤러리 "고려대 캠퍼스"
// 항목으로 옮기고 싶으면 그쪽에서 재사용할 수 있습니다.
// 모바일에서는 화면을 3분할하지 않고 한 장씩 크게 보여주므로, 세로로 긴 이 사진들이
// 계속 쓰입니다.
const HERO_IMAGES = [1, 2, 3, 4, 7, 9, 12, 22, 26].map(
  (n) => `/images/hero/hero-${String(n).padStart(2, '0')}.jpg`
)

// 데스크톱 전용 히어로 사진 - 학교에서 받은 가로로 넓은 공식 사진 9장(분수대, 본관,
// 정문, 항공뷰 등). 세로 사진 3분할 대신 화면 전체를 채우는 가로 배너 한 장으로
// 보여줘야 잘리지 않고 예쁘게 나와서, 위 HERO_IMAGES와 별도로 관리합니다.
// 2번째 사진(잔디밭 넓게 나온 컷)은 기본(가운데) 크롭이면 본관이 위쪽에서 잘려서
// position: 'top'으로 위쪽을 기준으로 자르도록 지정했습니다.
const HERO_IMAGES_DESKTOP = Array.from({ length: 9 }, (_, i) => ({
  src: `/images/hero-wide/hero-wide-${String(i + 1).padStart(2, '0')}.jpg`,
  ...(i === 1 ? { position: 'top' as const } : {}),
}))

export default function HomePage() {
  const [selectedMedia, setSelectedMedia] = useState<GalleryItem | null>(null)

  // 홈 위젯 목록은 사진마다 축소 썸네일로 채워져 있을 수 있어(초기 로딩 속도를 위해),
  // 실제로 눌러서 크게 볼 때는 원본 화질을 따로 받아온다.
  const openMedia = async (item: GalleryItem) => {
    setSelectedMedia(item)
    if (item.mediaType !== 'PHOTO' || !item.thumbnailUrl) return
    try {
      const res = await galleryApi.getById(item.id)
      const full = res.data as GalleryItem
      setSelectedMedia((prev) => (prev && prev.id === item.id ? { ...prev, mediaUrl: full.mediaUrl } : prev))
    } catch {
      // 무시 — 실패해도 이미 축소본이 떠 있으니 화면 자체는 문제없다.
    }
  }

  const { data: recentEvents } = useQuery({
    queryKey: ['events', 'recent'],
    queryFn: async () => (await eventsApi.getList({ recentOnly: true, pageSize: 3 })).data as PagedResult<EventList>,
  })

  const { data: upcomingEvents } = useQuery({
    queryKey: ['events', 'upcoming'],
    queryFn: async () => (await eventsApi.getList({ upcomingOnly: true, pageSize: 3 })).data as PagedResult<EventList>,
  })

  // "최근 및 다가오는 행사" - 최근 지난 행사 + 다가오는 행사를 합친 뒤, 그냥 일자 역순
  // (미래가 위, 과거가 아래)으로 정렬해서 앞에서 3개만 보여줍니다.
  const now = Date.now()
  const nearbyEvents = [...(recentEvents?.items ?? []), ...(upcomingEvents?.items ?? [])]
    .sort((a, b) => new Date(b.eventDate).getTime() - new Date(a.eventDate).getTime())
    .slice(0, 3)

  // 우리 이야기는 회원 전용이라, 비회원에게는 목록 대신 로그인 안내를 보여줍니다. (공지사항은 공개)
  const { isAuthenticated } = useAuthStore()
  const membersOnlyRow = (
    <li className="px-4 py-3 text-sm text-gray-400">
      회원 전용입니다. <Link to="/login" className="text-crimson hover:underline">로그인</Link> 후 확인해 주세요.
    </li>
  )

  const { data: notices } = useQuery({
    queryKey: ['articles', 'NOTICE'],
    queryFn: async () => (await articlesApi.getList({ category: 'NOTICE', pageSize: 3 })).data as PagedResult<ArticleList>,
  })

  const { data: stories } = useQuery({
    queryKey: ['articles', 'STORY'],
    queryFn: async () => (await articlesApi.getList({ category: 'STORY', pageSize: 3 })).data as PagedResult<ArticleList>,
    enabled: isAuthenticated,
  })

  // 행사에 연결된 사진/영상("최근 행사 미디어")과 교가·응원가 등 특정 행사와 무관한
  // 고대 자료("고대 자료실")를 서로 섞이지 않도록 분리해서 보여줍니다.
  // (캠퍼스 사진 "학교 갤러리" 섹션은 홈페이지에서는 제외 — /gallery?category=CAMPUS 에서 계속 볼 수 있습니다)
  const { data: media } = useQuery({
    queryKey: ['gallery', 'home', 'events'],
    queryFn: async () => (await galleryApi.getList({ hasEvent: true, showOnHome: true, pageSize: 4 })).data as PagedResult<GalleryItem>,
  })

  const { data: archive } = useQuery({
    queryKey: ['gallery', 'home', 'archive'],
    queryFn: async () => (await galleryApi.getList({ hasEvent: false, category: 'SCHOOL_SONG', showOnHome: true, pageSize: 4 })).data as PagedResult<GalleryItem>,
  })

  return (
    <div className="space-y-12">
      {/* 히어로 배너 - 캠퍼스 사진 슬라이드쇼 */}
      <CampusHero images={HERO_IMAGES} desktopImages={HERO_IMAGES_DESKTOP}>
        <p className="text-crimson-50/90 text-sm tracking-wide">KU CHICAGO — KOREA UNIVERSITY CHICAGO ALUMNI ASSOCIATION</p>
        <h1 className="text-2xl md:text-4xl font-bold leading-snug">
          자유·정의·진리, 시카고에 울려 퍼지는 호랑이의 기상
        </h1>
        <p className="text-crimson-50/90">1950년대부터 이어져 온 시카고 및 미중서부 고대인의 네트워크</p>
        <div className="flex flex-wrap justify-center gap-3 pt-2">
          <Link to="/events" className="border-2 border-white text-white font-semibold px-5 py-2.5 rounded-lg hover:bg-white/10 transition-colors">
            다가오는 행사 보기
          </Link>
          <Link to="/join" className="bg-crimson text-white font-semibold px-5 py-2.5 rounded-lg shadow-sm hover:bg-crimson-800 transition-colors">
            신입 교우 등록
          </Link>
        </div>
      </CampusHero>

      {/* 공지사항 & 우리 이야기 */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-8">
        <div>
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-lg font-bold text-gray-800">공지사항</h2>
            <Link to="/community/notice" className="text-sm text-crimson hover:underline">더보기</Link>
          </div>
          <ul className="divide-y divide-gray-100 bg-white rounded-xl border border-gray-200 shadow-sm">
            {notices?.items.map((a) => (
              <li key={a.id}>
                <Link to={`/community/notice/${a.id}`} className="flex items-center justify-between gap-3 px-4 py-3 text-sm text-gray-700 hover:bg-crimson-50">
                  <span className="truncate flex items-center gap-2">
                    {a.membersOnly && <MembersOnlyBadge />}
                    <span className="truncate">{a.title}</span>
                  </span>
                  <span className="text-xs text-gray-400 shrink-0">{displayAuthorName(a.authorName)}</span>
                </Link>
              </li>
            ))}
            {!notices?.items.length && <li className="px-4 py-3 text-sm text-gray-400">공지사항이 없습니다.</li>}
          </ul>
        </div>
        <div>
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-lg font-bold text-gray-800">우리 이야기 (교우 소식)</h2>
            <Link to="/community/story" className="text-sm text-crimson hover:underline">더보기</Link>
          </div>
          <ul className="divide-y divide-gray-100 bg-white rounded-xl border border-gray-200 shadow-sm">
            {isAuthenticated && stories?.items.map((a) => (
              <li key={a.id}>
                <Link to={`/community/story/${a.id}`} className="flex items-center justify-between gap-3 px-4 py-3 text-sm text-gray-700 hover:bg-crimson-50">
                  <span className="truncate">{a.title}</span>
                  <span className="text-xs text-gray-400 shrink-0">{displayAuthorName(a.authorName)}</span>
                </Link>
              </li>
            ))}
            {!isAuthenticated && membersOnlyRow}
            {isAuthenticated && !stories?.items.length && <li className="px-4 py-3 text-sm text-gray-400">등록된 이야기가 없습니다.</li>}
          </ul>
        </div>
      </section>

      {/* 최근 및 다가오는 행사 */}
      <section>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-xl font-bold text-gray-800">최근 및 다가오는 행사</h2>
          <Link to="/events" className="text-sm text-crimson font-medium hover:underline">전체 일정 &rarr;</Link>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {nearbyEvents.map((ev) => (
            <EventPreviewCard key={ev.id} ev={ev} isPast={new Date(ev.eventDate).getTime() < now} />
          ))}
          {!nearbyEvents.length && (
            <p className="text-sm text-gray-400 col-span-3">등록된 행사가 없습니다.</p>
          )}
        </div>
      </section>

      {/* 최근 행사 미디어 */}
      <section>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-xl font-bold text-gray-800">최근 행사 미디어 (사진 &amp; 영상)</h2>
          {/* 행사 사진 전체 앨범은 회원 전용이라, 비회원에게는 전체보기 링크를 숨깁니다. */}
          {isAuthenticated && (
            <Link to="/gallery" className="text-sm text-crimson font-medium hover:underline">갤러리 전체보기 &rarr;</Link>
          )}
        </div>
        <MediaGrid items={media?.items} onSelect={openMedia} emptyText="등록된 미디어가 없습니다." />
      </section>

      {/* 고대 자료실 (교가, 응원가 등 특정 행사와 무관한 자료) */}
      <section>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-xl font-bold text-gray-800">고대 자료실 (교가 &amp; 응원가)</h2>
          <Link to="/gallery?category=SCHOOL_SONG" className="text-sm text-crimson font-medium hover:underline">갤러리 전체보기 &rarr;</Link>
        </div>
        <MediaGrid items={archive?.items} onSelect={openMedia} emptyText="등록된 자료가 없습니다." />
      </section>

      {selectedMedia && (
        <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 px-4" onClick={() => setSelectedMedia(null)}>
          <div className="max-w-5xl w-full" onClick={(e) => e.stopPropagation()}>
            {selectedMedia.mediaType === 'PHOTO' ? (
              <img src={selectedMedia.mediaUrl} alt={selectedMedia.title} className="max-w-full max-h-[85vh] w-auto h-auto object-contain rounded-xl mx-auto" />
            ) : (
              <iframe
                className="w-full aspect-video rounded-xl"
                src={getVideoEmbedUrl(selectedMedia.mediaUrl)}
                allowFullScreen
              />
            )}
            <p className="text-white text-center mt-3">{mediaLabel(selectedMedia)}</p>
            {selectedMedia.description && (
              <p className="text-gray-300 text-sm text-center mt-1">{selectedMedia.description}</p>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

// 홈 화면 "최근 행사" / "다가오는 행사" 위젯에서 공통으로 쓰는 행사 미리보기 카드.
// /events 페이지의 카드와 같은 톤(예정/종료 뱃지, 미니 달력 날짜 배지)으로 통일해서,
// 홈에서 보던 카드와 행사 목록 페이지의 카드가 서로 다르게 느껴지지 않도록 합니다.
function EventPreviewCard({ ev, isPast }: { ev: EventList; isPast: boolean }) {
  const navigate = useNavigate()
  // 참가 신청(RSVP)은 회원만 가능 — 비회원에게는 행사 정보 보기 버튼만 보여줍니다.
  const { isAuthenticated } = useAuthStore()
  const eventDate = new Date(ev.eventDate)

  return (
    <div
      onClick={() => navigate(`/events/${ev.id}`)}
      className={`rounded-xl p-4 shadow-sm hover:shadow-md transition-shadow border cursor-pointer ${
        isPast ? 'bg-gray-50 border-gray-200' : 'bg-white border-crimson/40'
      }`}
    >
      <span className={`inline-block text-xs font-semibold px-2 py-0.5 rounded-full mb-2 ${
        isPast ? 'bg-gray-200 text-gray-500' : 'bg-crimson-50 text-crimson'
      }`}>
        {isPast ? '종료' : '신청 접수중'}
      </span>

      <div className="flex gap-3">
        {/* 미니 달력 뱃지 - /events 페이지와 동일하게 월/일을 숫자로 강조 */}
        <div className={`flex flex-col items-center justify-center w-11 h-11 rounded-lg flex-shrink-0 ${
          isPast ? 'bg-gray-200 text-gray-500' : 'bg-crimson-50 text-crimson'
        }`}>
          <span className="text-[8px] font-bold uppercase leading-none">{format(eventDate, 'MMM')}</span>
          <span className="text-sm font-extrabold leading-none mt-0.5">{format(eventDate, 'd')}</span>
        </div>
        <div className="min-w-0">
          <h3 className="font-bold text-gray-800">{ev.title}</h3>
          <p className="text-sm text-gray-500">{format(eventDate, 'yyyy년 (EEE) HH:mm')}</p>
        </div>
      </div>

      <p className="text-sm text-gray-500 mt-2 mb-3">
        장소: {ev.location}
        {ev.googleMapsUrl && (
          <a
            href={getGoogleMapsLink(ev.googleMapsUrl)}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            className="ml-2 text-crimson hover:underline"
          >
            지도에서 보기 &gt;
          </a>
        )}
      </p>

      {isPast ? (
        <Link
          to={`/events/${ev.id}`}
          onClick={(e) => e.stopPropagation()}
          className="text-sm text-crimson font-medium hover:underline"
        >
          자세히 보기 &gt;
        </Link>
      ) : (
        <Link
          to={`/events/${ev.id}`}
          onClick={(e) => e.stopPropagation()}
          className="inline-block text-xs font-semibold text-white bg-crimson rounded-full px-4 py-1.5 hover:bg-crimson-800 transition-colors"
        >
          {isAuthenticated ? '참가 신청 (RSVP) 바로가기' : '행사 자세히 보기'} &gt;
        </Link>
      )}
    </div>
  )
}

// 행사에 연결된 미디어는 "행사명 - 사진/영상 제목" 형식으로, 행사와 무관한 자료(교가 등)는
// 제목만 표시합니다.
function mediaLabel(m: GalleryItem): string {
  return m.eventTitle ? `${m.eventTitle} - ${m.title}` : m.title
}

function MediaGrid({
  items, onSelect, emptyText,
}: { items?: GalleryItem[]; onSelect: (item: GalleryItem) => void; emptyText: string }) {
  return (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
      {items?.map((m) => {
        const videoThumb = m.mediaType === 'VIDEO' ? (m.thumbnailUrl || getVideoThumbnail(m.mediaUrl)) : null
        return (
          <button
            key={m.id}
            onClick={() => onSelect(m)}
            className="text-left group"
          >
            <div className="rounded-xl overflow-hidden bg-gray-100 aspect-square relative">
              {m.mediaType === 'PHOTO' ? (
                <img src={m.mediaUrl} alt={m.title} loading="lazy" className="w-full h-full object-cover group-hover:scale-105 transition-transform" />
              ) : videoThumb ? (
                <>
                  <img src={videoThumb} alt={m.title} loading="lazy" className="w-full h-full object-cover group-hover:scale-105 transition-transform" />
                  <div className="absolute inset-0 flex items-center justify-center bg-black/25 text-white text-2xl">▶</div>
                </>
              ) : (
                <div className="w-full h-full flex items-center justify-center bg-gray-800 text-white text-sm px-2 text-center">
                  ▶ {m.title}
                </div>
              )}
              <span className="absolute top-2 left-2 text-[10px] bg-black/60 text-white px-2 py-0.5 rounded">
                {m.mediaType === 'PHOTO' ? '사진' : '영상'}
              </span>
            </div>
            <p className="text-sm text-gray-700 mt-1.5 truncate">{mediaLabel(m)}</p>
          </button>
        )
      })}
      {!items?.length && (
        <p className="text-sm text-gray-400 col-span-4">{emptyText}</p>
      )}
    </div>
  )
}
