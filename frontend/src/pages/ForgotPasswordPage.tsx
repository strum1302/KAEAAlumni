import { useState } from 'react'
import { Link } from 'react-router-dom'
import toast from 'react-hot-toast'
import { authApi } from '../api'

// 비밀번호 찾기 — 이메일을 넣으면 1시간짜리 재설정 링크를 보낸다.
// 등록 여부와 관계없이 같은 안내를 보여준다 (어떤 이메일이 회원인지 밖에서 알 수 없게).
export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('')
  const [loading, setLoading] = useState(false)
  const [sent, setSent] = useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    try {
      await authApi.forgotPassword(email.trim())
      setSent(true)
    } catch (err: any) {
      toast.error(err?.response?.data?.message || '요청에 실패했습니다. 잠시 후 다시 시도해주세요.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 px-4">
      <div className="w-full max-w-sm bg-white border border-gray-200 rounded-2xl shadow-sm p-8">
        <div className="text-center mb-6">
          <div className="w-12 h-12 rounded-full bg-crimson text-white flex items-center justify-center font-bold mx-auto mb-3">KU</div>
          <h1 className="text-lg font-bold text-gray-800">비밀번호 찾기</h1>
          <p className="text-xs text-gray-500 mt-1">가입하신 이메일로 재설정 링크를 보내드립니다.</p>
        </div>

        {sent ? (
          <div className="text-sm text-gray-600 space-y-3 text-center">
            <p>등록된 이메일이라면 <b>{email}</b>(으)로 비밀번호 재설정 링크를 보내드렸습니다.</p>
            <p className="text-xs text-gray-400">링크는 1시간 동안 유효합니다. 메일이 보이지 않으면 스팸함도 확인해주세요.</p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-sm text-gray-600 mb-1">이메일</label>
              <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-crimson/40" />
            </div>
            <button type="submit" disabled={loading}
              className="w-full bg-crimson text-white font-medium py-2.5 rounded-lg hover:bg-crimson-800 transition-colors disabled:opacity-60">
              {loading ? '보내는 중...' : '재설정 링크 받기'}
            </button>
          </form>
        )}

        <p className="text-center text-sm text-gray-500 mt-5">
          <Link to="/login" className="text-crimson font-medium hover:underline">로그인으로 돌아가기</Link>
        </p>
      </div>
    </div>
  )
}
