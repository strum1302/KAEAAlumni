import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { authApi } from '../../api'
import { useAuthStore } from '../../store/authStore'

// 승인 대기(PENDING) 회원에게 모든 페이지 대신 보여주는 안내 화면.
// 들어올 때 한 번, 그리고 "승인 여부 확인" 버튼을 누를 때 토큰을 갱신해서 최신 승인 상태를 받아온다.
// (토큰에 승인 상태가 실려 있어서, 관리자가 승인해도 갱신 전까지는 예전 상태가 남아 있기 때문)
export default function PendingApproval() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { member, refreshToken, setAuth, logout } = useAuthStore()
  const [checking, setChecking] = useState(false)

  const checkStatus = async (silent: boolean) => {
    if (!refreshToken) return
    setChecking(true)
    try {
      const { data } = await authApi.refresh(refreshToken)
      setAuth(data.member, data.accessToken, data.refreshToken)
      if (data.member.status !== 'PENDING') {
        // 비회원 기준으로 받아둔 화면 데이터를 회원 기준으로 다시 불러온다.
        queryClient.invalidateQueries()
        toast.success('교우 명부 등록이 승인되었습니다. 환영합니다!')
      } else if (!silent) {
        toast('아직 승인 대기 중입니다.')
      }
    } catch (err: any) {
      // 거절되었거나 세션이 만료된 경우
      logout()
      toast.error(err?.response?.data?.message || '다시 로그인해 주세요.')
      navigate('/login')
    } finally {
      setChecking(false)
    }
  }

  useEffect(() => {
    checkStatus(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const handleLogout = () => {
    logout()
    navigate('/')
  }

  return (
    <div className="max-w-lg mx-auto bg-white border border-gray-200 rounded-2xl shadow-sm p-8 text-center">
      <div className="w-12 h-12 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center text-xl font-bold mx-auto mb-4">
        ⏳
      </div>
      <h1 className="text-xl font-bold text-gray-800 mb-2">교우 명부 등록 승인 대기 중</h1>
      <p className="text-sm text-gray-600 leading-relaxed">
        {member?.name} 님의 교우 명부 등록 신청이 접수되었습니다.<br />
        교우회 관리자가 확인 후 승인하면 이메일로 안내해 드리며,<br />
        그때부터 게시판·행사 참가신청 등 회원 기능을 이용하실 수 있습니다.
      </p>
      {member && !member.emailVerified && (
        <p className="text-xs text-gray-400 mt-3">
          가입하신 이메일({member.email})로 보내드린 인증 메일도 확인해 주세요.
        </p>
      )}
      <div className="flex justify-center gap-3 mt-6">
        <button
          onClick={() => checkStatus(false)}
          disabled={checking}
          className="bg-crimson text-white text-sm font-medium px-4 py-2 rounded-lg hover:bg-crimson-800 disabled:opacity-60"
        >
          {checking ? '확인 중...' : '승인 여부 확인'}
        </button>
        <button
          onClick={handleLogout}
          className="border border-gray-300 text-gray-600 text-sm px-4 py-2 rounded-lg hover:bg-gray-50"
        >
          로그아웃
        </button>
      </div>
      <p className="text-xs text-gray-400 mt-6">문의: info@kuchicago.org</p>
    </div>
  )
}
