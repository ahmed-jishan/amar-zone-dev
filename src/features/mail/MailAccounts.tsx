'use client'

import { useState } from 'react'
import { Check, LogOut, Plus, UserRound } from 'lucide-react'
import type { MailAccount } from '@/lib/mail/gmailAuth'
import PostDialog from './PostDialog'

export default function MailAccounts({ bn, accounts, active, pending, blocked, error, onClose, onAdd, onSwitch, onRemove }: {
  bn: boolean; accounts: readonly {account: MailAccount; connected: boolean; remembered?: boolean}[]; active: MailAccount | null
  pending: boolean; blocked: string | null; error: string; onClose: () => void; onAdd: () => void
  onSwitch: (account: MailAccount, connected: boolean) => void; onRemove: (account: MailAccount) => void
}) {
  const [removing, setRemoving] = useState<string | null>(null)
  return <PostDialog title={bn ? 'মেইল অ্যাকাউন্ট' : 'Mail accounts'} caption={bn ? 'ডাকঘর / ঠিকানা' : 'Postroom / Addresses'} bn={bn} onClose={onClose}>
    <div className="post-dialog-pad">
      <p className="post-deck">{bn ? 'যে ঠিকানাটি বেছে নেবেন, শুধু তার মেইল, ড্রাফট ও পরিষ্কারের ইতিহাস দেখবেন।' : 'Choose the address to work from. Mail, drafts and cleanup history belong to that mailbox alone.'}</p>
      <ul className="post-account-list">{accounts.map(({account, connected, remembered}) => <li key={account.id}>
        <div className="post-account-line">
          <button type="button" className="post-account-pick" disabled={pending || (!!blocked && !connected)}
            aria-label={`${connected ? (bn ? 'বেছে নিন' : 'Switch to') : (bn ? 'আবার যুক্ত করুন' : 'Reconnect')} ${account.email}`}
            aria-pressed={active?.id === account.id} onClick={() => onSwitch(account, connected)}>
            <span className={`post-avatar${active?.id === account.id ? ' is-current' : ''}`} aria-hidden="true">{account.email.slice(0, 1).toLocaleUpperCase()}</span>
            <span className="post-account-type"><b dir="ltr">{account.email}</b><small>{active?.id === account.id ? (bn ? 'এখন খোলা' : 'Currently open') : connected ? (bn ? 'বদলানো যাবে' : 'Ready to switch') : (bn ? 'আবার অনুমতি দিন' : 'Reconnect to open')}{remembered === false && (bn ? ' · শুধু এই সেশনে' : ' · this session only')}</small></span>
            {active?.id === account.id && <Check size={17} aria-hidden="true" />}
          </button>
          <button type="button" className="post-icon" disabled={pending} aria-label={`${bn ? 'ডিভাইস থেকে সরান' : 'Remove'} ${account.email}`} onClick={() => setRemoving(account.id)}><LogOut size={16} aria-hidden="true" /></button>
        </div>
        {removing === account.id && <div className="post-remove-review">
          <p>{bn ? 'এই ডিভাইসের তালিকা থেকে সরাবেন? Gmail-এর কোনো মেইল মুছবে না। আগে করা Cleanup ফেরাতে একই ঠিকানা আবার যুক্ত করতে পারবেন।' : 'Remove from this device? No Gmail messages will be deleted. Reconnect this address to access its existing cleanup history.'}</p>
          <div className="post-tool-row"><button type="button" className="post-btn post-btn--danger" disabled={pending} onClick={() => { onRemove(account); setRemoving(null) }}>{bn ? 'ডিভাইস থেকে সরান' : 'Remove from device'}</button><button type="button" className="post-btn" onClick={() => setRemoving(null)}>{bn ? 'রাখুন' : 'Keep account'}</button></div>
        </div>}
      </li>)}</ul>
      {!accounts.length && <div className="post-account-empty"><UserRound size={20} aria-hidden="true" />{bn ? 'এই ডিভাইসে কোনো ঠিকানা মনে রাখা নেই।' : 'No mailbox remembered on this device.'}</div>}
      {(error || blocked) && <p className="post-notice" role={error ? 'alert' : 'status'}>{error || blocked}</p>}
      <button type="button" className="post-btn post-btn--ink post-add-account" disabled={pending || !!blocked} onClick={onAdd}><Plus size={18} aria-hidden="true" />{pending ? (bn ? 'Google-এর অপেক্ষায়…' : 'Waiting for Google…') : (bn ? 'Gmail অ্যাকাউন্ট যোগ করুন' : 'Add Gmail account')}</button>
      <p className="post-smallprint">{bn ? 'শুধু যাচাই করা ঠিকানা এই ডিভাইসে মনে রাখা হয়। অনুমতির টোকেন সংরক্ষণ করা হয় না। ডিভাইস থেকে সরালে Google-এর আগের অনুমতি বাতিল হয় না।' : 'Only verified account identities are remembered here. Tokens stay in memory. Removing an account here does not revoke consent at Google.'}</p>
    </div>
  </PostDialog>
}
