import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import toast from 'react-hot-toast'
import { authApi } from '../api'
import { useAuthStore } from '../store/authStore'

// 메일로 받은 링크(/reset-password?token=...)에서 새 비밀번호를 설정한다.
export default function ResetPasswordPage() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const token = params.get('token') || ''
  const logout = useAuthStore((s) => s.logout)
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [loading, setLoading] = useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (password.length < 8) {
      toast.error('새 비밀번호는 8자 이상이어야 합니다.')
      return
    }
    if (password !== confirm) {
      toast.error('두 비밀번호가 일치하지 않습니다.')
      return
    }
    setLoading(true)
    try {
      const { data } = await authApi.resetPassword(token, password)
      // 이 브라우저에 남아 있던 예전 로그인 정보는 지운다 (서버에서도 세션을 끊었다).
      logout()
      toast.success(data?.message || '새 비밀번호가 설정되었습니다.')
      navigate('/login')
    } catch (err: any) {
      toast.error(err?.response?.data?.message || '비밀번호 설정에 실패했습니다.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 px-4">
      <div className="w-full max-w-sm bg-white border border-gray-200 rounded-2xl shadow-sm p-8">
        <div className="text-center mb-6">
          <div className="w-12 h-12 rounded-full bg-crimson text-white flex items-center justify-center font-bold mx-auto mb-3">KU</div>
          <h1 className="text-lg font-bold text-gray-800">새 비밀번호 설정</h1>
          <p className="text-xs text-gray-500 mt-1">8자 이상으로 입력해주세요.</p>
        </div>

        {!token ? (
          <p className="text-sm text-gray-600 text-center">
            링크가 올바르지 않습니다. 메일의 링크를 다시 눌러 주시거나, 비밀번호 찾기에서 새로 받아 주세요.
          </p>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-sm text-gray-600 mb-1">새 비밀번호</label>
              <input type="password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)}
                autoComplete="new-password"
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-crimson/40" />
            </div>
            <div>
              <label className="block text-sm text-gray-600 mb-1">새 비밀번호 확인</label>
              <input type="password" required minLength={8} value={confirm} onChange={(e) => setConfirm(e.target.value)}
                autoComplete="new-password"
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-crimson/40" />
            </div>
            <button type="submit" disabled={loading}
              className="w-full bg-crimson text-white font-medium py-2.5 rounded-lg hover:bg-crimson-800 transition-colors disabled:opacity-60">
              {loading ? '저장 중...' : '새 비밀번호 저장'}
            </button>
          </form>
        )}

        <p className="text-center text-sm text-gray-500 mt-5">
          <Link to="/forgot-password" className="text-gray-500 hover:text-crimson hover:underline">링크가 만료되었나요? 다시 받기</Link>
        </p>
      </div>
    </div>
  )
}
