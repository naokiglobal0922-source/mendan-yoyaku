import { NextRequest, NextResponse } from 'next/server'
import { getSpreadsheetId, takeDueReminders } from '@/lib/google'
import { sendLineNotification } from '@/lib/line'
import { TEACHERS } from '@/lib/teachers'

export const dynamic = 'force-dynamic'

// 面談の何分前から通知するか
const REMIND_BEFORE_MINUTES = 180

const SCHOOL_NAME: Record<string, string> = { tsuruse: '鶴瀬', fujimino: 'ふじみ野', kawagoe: '川越' }

function nowInJapan() {
  const jst = new Date(Date.now() + 9 * 60 * 60 * 1000)
  return {
    dateStr: `${jst.getUTCMonth() + 1}/${jst.getUTCDate()}`,
    minutes: jst.getUTCHours() * 60 + jst.getUTCMinutes(),
  }
}

// GitHub Actions から10分ごとに呼ばれ、開始3時間前を過ぎた当日の予約をLINEグループに知らせる
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const { dateStr, minutes } = nowInJapan()
  const lines: string[] = []
  const errors: string[] = []

  for (const teacher of TEACHERS) {
    try {
      const due = await takeDueReminders(getSpreadsheetId(teacher.id), dateStr, minutes, REMIND_BEFORE_MINUTES)
      for (const b of due) {
        const school = b.school ? `［${SCHOOL_NAME[b.school] ?? b.school}］` : ''
        const h = Math.floor(b.minutesLeft / 60), m = b.minutesLeft % 60
        const left = `あと${h ? `${h}時間` : ''}${m ? `${m}分` : ''}`
        lines.push(`${b.slot}〜（${left}）${teacher.name}先生${school}\n　${b.studentName}さん（${b.type}）`)
      }
    } catch (e) {
      console.error(`リマインドの確認に失敗しました: ${teacher.id}`, e)
      errors.push(teacher.id)
    }
  }

  if (lines.length) {
    await sendLineNotification(`【本日の面談リマインド】${dateStr}\n\n${lines.join('\n\n')}`)
  }
  return NextResponse.json({ ok: errors.length === 0, sent: lines.length, errors })
}
