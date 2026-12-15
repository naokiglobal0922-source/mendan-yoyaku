import { NextRequest, NextResponse } from 'next/server'
import { getSlotStatusForDate, writeBooking, cancelBooking, getSpreadsheetId } from '@/lib/google'
import { sendLineNotification } from '@/lib/line'
import { isValidEmail, sendBookingMail } from '@/lib/mail'
import { TEACHERS, THREE_PARTY_TYPE, isThreePartyOnly } from '@/lib/teachers'

const SCHOOL_SHORT: Record<string, string> = {
  tsuruse: '鶴瀬',
  fujimino: 'ふじみ野',
  kawagoe: '川越',
}
const schoolLabel = (id?: string) => (id ? SCHOOL_SHORT[id] ?? id : '')
const teacherName = (id?: string) => TEACHERS.find(t => t.id === id)?.name ?? id ?? ''
const AUDIENCE_LABEL: Record<string, string> = {
  eimei: '予備校生',
  koutoubu: '高等部',
  shinki: '新規',
}
const audienceLabel = (id?: string) => (id ? AUDIENCE_LABEL[id] ?? id : '')

export async function GET(request: NextRequest) {
  const date = request.nextUrl.searchParams.get('date')
  const excludeSlot = request.nextUrl.searchParams.get('excludeSlot') ?? undefined
  const teacherId = request.nextUrl.searchParams.get('teacher')
  const schoolId = request.nextUrl.searchParams.get('school') ?? undefined
  if (!date) return NextResponse.json({ error: 'date required' }, { status: 400 })
  if (!teacherId) return NextResponse.json({ error: 'teacher required' }, { status: 400 })

  try {
    const spreadsheetId = getSpreadsheetId(teacherId)
    const isDebug = request.nextUrl.searchParams.get('_debug') === '1'
    const slots = await getSlotStatusForDate(spreadsheetId, date, excludeSlot, schoolId, teacherId ?? undefined, isDebug)
    return NextResponse.json({ date, slots })
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json()
    const { teacherId, schoolId, audience, date, slot, studentName, type, note, email } = body

    if (!teacherId || !date || !slot || !studentName || !type) {
      return NextResponse.json({ error: '必須項目が不足しています' }, { status: 400 })
    }

    if (email && !isValidEmail(email)) {
      return NextResponse.json({ error: 'メールアドレスの形式が正しくありません' }, { status: 400 })
    }

    if (isThreePartyOnly(audience, schoolId) && type !== THREE_PARTY_TYPE) {
      return NextResponse.json({ error: 'こちらの校舎では３者以上での面談をお願いしています。ページを開き直してご予約ください' }, { status: 400 })
    }

    const spreadsheetId = getSpreadsheetId(teacherId)
    const slots = await getSlotStatusForDate(spreadsheetId, date, undefined, schoolId, teacherId)
    const target = slots.find(s => s.slot === slot)
    if (target?.booked) {
      return NextResponse.json({ error: 'この枠は予約できません（予約済みまたは直前に別の予定があります）' }, { status: 409 })
    }

    await writeBooking(spreadsheetId, date, slot, studentName, type, schoolId, note, email)

    const msg = `【面談予約】\n区分: ${audienceLabel(audience)}\n先生: ${teacherName(teacherId)}\n校舎: ${schoolLabel(schoolId)}\n生徒名: ${studentName}\n日時: ${date} ${slot}\n種別: ${type}${note ? `\n${note}` : ''}`
    await sendLineNotification(msg)
    if (email) await sendBookingMail({ kind: 'booked', to: email, studentName, teacher: teacherName(teacherId), school: schoolLabel(schoolId), date, slot, type, note })

    return NextResponse.json({ success: true })
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 })
  }
}

export async function PUT(request: NextRequest) {
  try {
    const body = await request.json()
    const { teacherId, schoolId, audience, date, oldSlot, newSlot, studentName, type, note, email } = body

    if (!teacherId || !date || !oldSlot || !newSlot || !studentName || !type) {
      return NextResponse.json({ error: '必須項目が不足しています' }, { status: 400 })
    }

    if (email && !isValidEmail(email)) {
      return NextResponse.json({ error: 'メールアドレスの形式が正しくありません' }, { status: 400 })
    }

    if (isThreePartyOnly(audience, schoolId) && type !== THREE_PARTY_TYPE) {
      return NextResponse.json({ error: 'こちらの校舎では３者以上での面談をお願いしています。ページを開き直してご予約ください' }, { status: 400 })
    }

    const spreadsheetId = getSpreadsheetId(teacherId)

    if (oldSlot !== newSlot) {
      const slots = await getSlotStatusForDate(spreadsheetId, date, oldSlot, schoolId, teacherId)
      const target = slots.find(s => s.slot === newSlot)
      if (target?.booked) {
        return NextResponse.json({ error: '変更先の枠は予約できません' }, { status: 409 })
      }
    }

    // 変更時に未入力なら、予約時のメールアドレスを引き継ぐ
    const { email: savedEmail } = await cancelBooking(spreadsheetId, date, oldSlot)
    const mailTo = email || savedEmail
    await writeBooking(spreadsheetId, date, newSlot, studentName, type, schoolId, note, mailTo)

    const msg = `【面談予約変更】\n区分: ${audienceLabel(audience)}\n先生: ${teacherName(teacherId)}\n校舎: ${schoolLabel(schoolId)}\n生徒名: ${studentName}\n変更前: ${date} ${oldSlot}\n変更後: ${date} ${newSlot}\n種別: ${type}${note ? `\n${note}` : ''}`
    await sendLineNotification(msg)
    if (mailTo) await sendBookingMail({ kind: 'changed', to: mailTo, studentName, teacher: teacherName(teacherId), school: schoolLabel(schoolId), date, slot: newSlot, oldSlot, type, note })

    return NextResponse.json({ success: true })
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 })
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const body = await request.json()
    const { teacherId, schoolId, audience, date, slot, studentName } = body

    if (!teacherId || !date || !slot) {
      return NextResponse.json({ error: '必須項目が不足しています' }, { status: 400 })
    }

    const spreadsheetId = getSpreadsheetId(teacherId)
    const { email: mailTo, type } = await cancelBooking(spreadsheetId, date, slot)

    const msg = `【面談予約キャンセル】\n区分: ${audienceLabel(audience)}\n先生: ${teacherName(teacherId)}\n校舎: ${schoolLabel(schoolId)}\n生徒名: ${studentName || '不明'}\n日時: ${date} ${slot}`
    await sendLineNotification(msg)
    if (mailTo) await sendBookingMail({ kind: 'cancelled', to: mailTo, studentName: studentName || 'ご予約者', teacher: teacherName(teacherId), school: schoolLabel(schoolId), date, slot, type })

    return NextResponse.json({ success: true })
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 })
  }
}
