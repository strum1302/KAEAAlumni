import { useState } from 'react'
import toast from 'react-hot-toast'
import { membersApi } from '../api'

interface Target {
  id: string
  name: string
  email: string
}

// 관리자 화면: 공통 비밀번호를 쓰는 계정에 비밀번호 재설정 링크 일괄 발송.
// 1) 현재 공통 비밀번호 입력 → 대상 확인  2) 확인 후 발송 (공통 비밀번호 즉시 무효화 + 회원별 7일 링크)
export default function BulkPasswordReset() {
  const [open, setOpen] = useState(false)
  const [password, setPassword] = useState('')
  const [targets, setTargets] = useState<Target[] | null>(null)
  const [busy, setBusy] = useState<'preview' | 'send' | null>(null)

  const reset = () => {
    setPassword('')
    setTargets(null)
  }

  const handlePreview = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy('preview')
    try {
      const { data } = await membersApi.passwordResetPreview(password)
      setTargets(data.members as Target[])
    } catch (err: any) {
      toast.error(err?.response?.data?.message || '대상 확인에 실패했습니다.')
    } finally {
      setBusy(null)
    }
  }

  const handleSend = async () => {
    if (!targets?.length) return
    const confirmed = window.confirm(
      `${targets.length}명에게 비밀번호 재설정 안내 메일을 보냅니다.\n\n` +
      '보내는 즉시 이 계정들의 기존 공통 비밀번호는 사용할 수 없게 되고, ' +
      '각 회원은 메일의 링크(7일 유효)로 새 비밀번호를 설정해야 로그인할 수 있습니다.\n\n계속하시겠습니까?'
    )
    if (!confirmed) return

    setBusy('send')
    try {
      const { data } = await membersApi.passwordResetSend(password)
      toast.success(data?.message || '발송했습니다.', { duration: 6000 })
      reset()
      setOpen(false)
    } catch (err: any) {
      toast.error(err?.response?.data?.message || '발송에 실패했습니다.')
    } finally {
      setBusy(null)
    }
  }

  if (!open) {
    return (
      <div className="flex justify-end">
        <button
          onClick={() => setOpen(true)}
          className="text-sm border border-gray-300 bg-white text-gray-700 px-3 py-2 rounded-lg hover:border-crimson hover:text-crimson whitespace-nowrap"
        >
          비밀번호 재설정 안내 일괄 발송
        </button>
      </div>
    )
  }

  return (
    <div className="bg-white border border-crimson/30 rounded-xl p-4">
      <div className="flex items-start justify-between gap-3 mb-3">
        <div>
          <h2 className="font-bold text-gray-800">비밀번호 재설정 안내 일괄 발송</h2>
          <p className="text-xs text-gray-500 mt-1 leading-relaxed">
            지금 여러 계정이 함께 쓰는 공통 비밀번호를 입력하면, 그 비밀번호로 로그인되는 계정만 골라 보여줍니다.<br />
            발송하면 그 계정들의 공통 비밀번호는 즉시 무효화되고, 회원마다 7일간 유효한 비밀번호 설정 링크가 메일로 갑니다.<br />
            관리자 본인 계정은 제외됩니다. 본인 비밀번호는 마이페이지에서 직접 바꿔주세요.
          </p>
        </div>
        <button onClick={() => { reset(); setOpen(false) }} className="text-sm text-gray-400 hover:text-gray-600">닫기</button>
      </div>

      <form onSubmit={handlePreview} className="flex flex-col sm:flex-row gap-2">
        <input
          type="password"
          required
          placeholder="현재 공통 비밀번호"
          value={password}
          autoComplete="off"
          onChange={(e) => { setPassword(e.target.value); setTargets(null) }}
          className="border border-gray-300 rounded-lg px-3 py-2 text-sm sm:w-64"
        />
        <button
          type="submit"
          disabled={busy !== null}
          className="text-sm border border-gray-300 px-3 py-2 rounded-lg hover:bg-gray-50 disabled:opacity-50"
        >
          {busy === 'preview' ? '확인 중... (계정 수에 따라 수십 초)' : '대상 확인'}
        </button>
      </form>

      {targets && (
        <div className="mt-4">
          {targets.length === 0 ? (
            <p className="text-sm text-gray-500">이 비밀번호를 쓰는 계정이 없습니다. 비밀번호를 다시 확인해주세요.</p>
          ) : (
            <>
              <p className="text-sm text-gray-700 mb-2">
                대상 <b>{targets.length}명</b>
              </p>
              <div className="max-h-48 overflow-y-auto border border-gray-100 rounded-lg text-xs text-gray-600 divide-y divide-gray-100">
                {targets.map((t) => (
                  <div key={t.id} className="px-3 py-1.5 flex justify-between gap-3">
                    <span>{t.name}</span>
                    <span className="text-gray-400">{t.email}</span>
                  </div>
                ))}
              </div>
              <button
                onClick={handleSend}
                disabled={busy !== null}
                className="mt-3 bg-crimson text-white text-sm font-medium px-4 py-2 rounded-lg hover:bg-crimson-800 disabled:opacity-60"
              >
                {busy === 'send' ? '발송 중...' : `${targets.length}명에게 발송`}
              </button>
            </>
          )}
        </div>
      )}
    </div>
  )
}
