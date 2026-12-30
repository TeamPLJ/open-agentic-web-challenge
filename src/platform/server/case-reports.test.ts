import {test} from 'node:test'
import assert from 'node:assert/strict'
import {attachInbox} from '../inbox/http.ts'
import {spaces} from './space.ts'

test('113 only a live case connection can prepare and submit its confirmed edition once',t=>{
  const pool=spaces('SOCIAL','https://desk.example',attachInbox,{})
  t.after(()=>pool.close())
  const {space}=pool.create()!
  const link=pool.issueReportLink(space)!
  const work=pool.reportLink(link)!
  const other=pool.reportLink(pool.issueReportLink(space)!)!
  const view=pool.issueView(space)!
  assert.equal(pool.lookup(link),undefined)
  assert.equal(pool.reportLink(view.view),undefined)
  const post=space.db.state(space.session).posts.find(p=>p.postId==='17' && p.service==='PROFILE')!
  const item={postId:post.postId,service:post.service,version:post.version}
  assert.equal(work('number',item),undefined)
  assert.ok(work('preview',{...item,service:'PHOTO'}))
  const photo=work('number',{...item,service:'PHOTO'}) as {requestId:string}
  assert.equal(work('ready',{requestId:photo.requestId}),true)
  assert.equal(work('send',{requestId:photo.requestId,postId:'17',formId:'F1',category:'NCII'}),undefined)
  assert.equal(work('preview',{...item,version:item.version+1}),undefined)
  assert.deepEqual(work('preview',item),{previewRef:'/preview/'+item.service+'/17/'+item.version})
  assert.equal(other('number',item),undefined)
  const {requestId}=work('number',item) as {requestId:string}
  assert.ok(requestId)
  const body={requestId,postId:item.postId,formId:'F1',category:'NCII'}
  assert.equal(work('send',body),undefined)
  assert.equal(other('ready',{requestId}),undefined)
  assert.equal(work('ready',{requestId}),true)
  assert.equal(work('ready',{requestId}),undefined)
  assert.equal(work('send',{...body,postId:'20'}),undefined)
  const result=work('send',body) as {code:string;receiptId:string}
  assert.equal(result.code,'PENDING')
  assert.equal(work('send',body),undefined)
  assert.equal((work('status',{requestId}) as typeof result).receiptId,result.receiptId)
  assert.equal(work('close',{}),true)
  assert.equal(work('status',{requestId}),undefined)
  assert.equal(pool.reportLink(link),undefined)
  assert.ok(pool.lookup(view.view))
})

for (const site of ['SOCIAL','VIDEO'] as const) test('113 '+site+' account switch, logout and expiry invalidate pending work',t=>{
  let now=Date.now()
  const pool=spaces(site,'https://desk.example',attachInbox,{now:()=>now})
  t.after(()=>pool.close())
  const {space}=pool.create()!
  const first=pool.issueReportLink(space)!
  const op=pool.reportLink(first)!
  const post=space.db.state(space.session).posts[0]
  const item={service:post.service,postId:post.postId,version:post.version}
  assert.ok(op('preview',item))
  space.session.epoch++
  assert.equal(op('preview',item),undefined)
  assert.equal(pool.reportLink(first),undefined)
  const second=pool.issueReportLink(space)!
  const pending=pool.reportLink(second)!
  assert.ok(pending('preview',item))
  pool.logout(space)
  pool.signIn(space)
  assert.equal(pending('preview',item),undefined)
  assert.equal(pool.reportLink(second),undefined)
  const third=pool.issueReportLink(space)!
  assert.ok(pool.reportLink(third))
  now=space.loginUntil
  assert.equal(pool.reportLink(third),undefined)
})
