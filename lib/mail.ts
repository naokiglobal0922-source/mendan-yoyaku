import nodemailer from 'nodemailer'

type BookingMail = {
  kind: 'booked' | 'changed' | 'cancelled'
  to: string
  studentName: string
  teacher: string
  school: string
  date: string
  slot: string
  oldSlot?: string
  type?: string
}

// 宛先は1件だけ（カンマ区切りなどで複数に送れないようにする）
export function isValidEmail(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 254 && /^[^\s@,;<>"()]+@[^\s@,;<>"()]+\.[^\s@,;<>"()]+$/.test(value)
}

// 誰でも送信できるフォームなので、本文に載せる入力値は1行・短めに制限する
const oneLine = (value: string) => String(value).replace(/\s+/g, ' ').trim().slice(0, 40)

const CONTENT = {
  booked: { subject: '【EIMEI予備校】面談のご予約が完了しました', lead: '面談のご予約を承りました。' },
  changed: { subject: '【EIMEI予備校】面談のご予約を変更しました', lead: '面談のご予約の変更を承りました。' },
  cancelled: { subject: '【EIMEI予備校】面談のご予約をキャンセルしました', lead: '面談のご予約のキャンセルを承りました。' },
}

// メールの失敗で予約処理そのものを失敗させない
export async function sendBookingMail(mail: BookingMail): Promise<void> {
  const user = process.env.GMAIL_USER
  const pass = process.env.GMAIL_APP_PASSWORD
  if (!user || !pass || !isValidEmail(mail.to)) return

  const { subject, lead } = CONTENT[mail.kind]
  const text = [
    `${oneLine(mail.studentName)} 様`,
    '',
    lead,
    '',
    ...(mail.oldSlot ? [`変更前: ${mail.date} ${mail.oldSlot}`, `変更後: ${mail.date} ${mail.slot}`] : [`日時: ${mail.date} ${mail.slot}`]),
    `先生: ${mail.teacher}`,
    ...(mail.school ? [`校舎: ${mail.school}`] : []),
    ...(mail.type ? [`種別: ${oneLine(mail.type)}`] : []),
    '',
    'このメールは自動送信です。お心当たりのない場合は破棄してください。',
    'EIMEI予備校',
  ].join('\n')

  try {
    const transporter = nodemailer.createTransport({
      service: 'gmail',
      auth: { user, pass },
      connectionTimeout: 5000,
      greetingTimeout: 5000,
      socketTimeout: 5000,
    })
    await transporter.sendMail({ from: { name: 'EIMEI予備校', address: user }, to: mail.to, subject, text })
  } catch (e) {
    console.error('予約メールの送信に失敗しました', e)
  }
}
