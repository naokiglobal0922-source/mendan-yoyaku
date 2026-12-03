import nodemailer from 'nodemailer'
import { TOPICS } from './teachers'

const APP_URL = 'https://mendan-yoyaku-kappa.vercel.app'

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
  note?: string
}

// 宛先は1件だけ（カンマ区切りなどで複数に送れないようにする）
export function isValidEmail(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 254 && /^[^\s@,;<>"()]+@[^\s@,;<>"()]+\.[^\s@,;<>"()]+$/.test(value)
}

// 誰でも送信できるフォームなので、本文に載せる入力値は1行・短めに制限する
const oneLine = (value: string) => String(value).replace(/\s+/g, ' ').trim().slice(0, 40)

// 自由記述は載せず、選択肢にある項目だけを取り出す
function extractTopics(note: string): string[] {
  const m = String(note).match(/【(?:話したいこと|相談したいこと)】(.+)/)
  return m ? m[1].split('、').filter(t => TOPICS.includes(t)) : []
}

const CONTENT = {
  booked: { subject: '【EIMEI予備校】面談のご予約が完了しました', lead: '面談のご予約が完了しました。' },
  changed: { subject: '【EIMEI予備校】面談のご予約を変更しました', lead: '面談のご予約を変更しました。' },
  cancelled: { subject: '【EIMEI予備校】面談のご予約をキャンセルしました', lead: '面談のご予約をキャンセルしました。' },
}

// メールの失敗で予約処理そのものを失敗させない
export async function sendBookingMail(mail: BookingMail): Promise<void> {
  const user = process.env.GMAIL_USER
  const pass = process.env.GMAIL_APP_PASSWORD
  if (!user || !pass || !isValidEmail(mail.to)) return

  const { subject, lead } = CONTENT[mail.kind]
  const topics = extractTopics(mail.note ?? '')
  const text = [
    `${oneLine(mail.studentName)} 様`,
    '',
    lead,
    '',
    ...(mail.oldSlot ? [`変更前: ${mail.date} ${mail.oldSlot}`, `変更後: ${mail.date} ${mail.slot}`] : [`日時: ${mail.date} ${mail.slot}`]),
    `先生: ${mail.teacher}`,
    ...(mail.school ? [`校舎: ${mail.school}`] : []),
    ...(mail.type ? [`面談内容: ${oneLine(mail.type)}`] : []),
    ...(topics.length ? ['話したいこと:', ...topics.map(t => `・${t}`)] : []),
    '',
    ...(mail.kind === 'cancelled' ? [] : ['▼変更・キャンセルはこちらから', APP_URL, '']),
    '※このメールは送信専用のため、ご返信いただけません。',
    '何かございましたら、公式LINEからご連絡ください。',
    '',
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
