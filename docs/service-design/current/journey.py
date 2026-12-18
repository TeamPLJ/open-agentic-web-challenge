from pathlib import Path
import json
from copy import deepcopy
from 예시.example_D01 import solve as D01
from 예시.example_D02 import solve as D02
from 예시.example_D03 import solve as D03
from 예시.example_D04 import solve as D04
from 예시.example_D05 import solve as D05
from 예시.example_D06 import solve as D06
from 예시.example_D07 import solve as D07
from 예시.example_D08 import solve as D08
from 예시.example_D09 import solve as D09
from 예시.example_D10 import solve as D10
from 예시.example_D11 import solve as D11
from 예시.example_D12 import solve as D12
from 예시.example_D13 import solve as D13
from 예시.example_D14 import solve as D14
from 예시.example_D15 import solve as D15
from 예시.example_D16 import solve as D16
from 예시.example_D17 import solve as D17
from 예시.example_P01 import solve as P01
from 예시.example_P02 import solve as P02
from 예시.example_P03 import solve as P03
from 예시.example_P04 import solve as P04
from 예시.example_P05 import solve as P05
from 예시.example_P06 import solve as P06
from 예시.example_P07 import solve as P07
from 예시.example_P08 import solve as P08
from 예시.example_P09 import solve as P09
from 예시.example_P10 import solve as P10
from 예시.example_P11 import solve as P11
from 예시.example_P12 import solve as P12
from 예시.example_P13 import solve as P13
from 예시.example_P14 import solve as P14
from 예시.example_P15 import solve as P15
from 예시.example_R01 import solve as R01
from 예시.example_R02 import solve as R02
from 예시.example_R03 import solve as R03
from 예시.example_R04 import solve as R04
from 예시.example_R05 import solve as R05
from 예시.example_R06 import solve as R06
from 예시.example_R07 import solve as R07
from 예시.example_R08 import solve as R08
from 예시.example_R09 import solve as R09
from 예시.example_R10 import solve as R10
from 예시.example_R11 import solve as R11
from 예시.example_K01 import solve as K01
from 예시.example_K02 import solve as K02
from 예시.example_K03 import solve as K03
from 예시.example_K04 import solve as K04
from 예시.example_K05 import solve as K05
from 예시.example_F01 import solve as F01
from 예시.example_F02 import solve as F02
from 예시.example_F03 import solve as F03
root=Path(__file__).parent
cases={f.stem:json.loads(f.read_text())['tests'] for f in (root/'작업별').glob('*.json')}
c='C6'; s='SOCIAL'; v='VIDEO'; n='NCII'; p='PROFILE'; a='SELF_ADULT'
stop=dict(state='STOP',calls=0); hold=dict(state='HOLD'); invalid=dict(state='INVALID')
desk=dict(caseId=c,type=n,types=[n],intimate=True,subject=a,region='US',clue='ACCOUNT')
sites=[s,v]; rights=['ACCOUNT','PUBLIC','REPORT']
grant=dict(caseId=c,sites=sites,grant='G1',purposes=rights)
post=dict(service=p,postId='17',version=2)
target=dict(caseId=c,site=s,type=n,qualified=True,person='U1',purpose='REPORT',facts='E1',evidenceVersion=1,**post)
videos=[dict(service=v,postId=k,version=1,alias='demo') for k in ['51','52']]
def question(k,t):
    return dict(caseId=c,person='U1',purpose='REPORT',facts='E1',type=n,target=k,common=['capacity','description'],local=['position','medium','timeRange'],answers=dict(position=v,medium='IMAGE',**({'timeRange':t} if t else {})))
first=question('VIDEO/51','00:12');first['answers'].update(capacity='SELF',description='공개에 동의하지 않은 동일 장면')
second=question('VIDEO/52',None)
answers=first['answers']
fields=list(first['common']+first['local'])
draft=dict(service=v,verified=True,directOnly=False,type=n,formId='Y1',postId='51',answers=answers,fields=fields,issued='QV1')
body=dict(postId='51',formId='Y1',category=n,requestId='QV1')
binding=dict(reason=n,caseId=c,site=v,account='U1',origin='video.example',session='S1',grant='G1',purpose='REPORT',action='report',target='VIDEO/51',version=1,answerVersion=1)
approval=dict(once=True,binding=binding,body=body)
reply=dict(site=v,requestId='QV1',receiptId='RV1',code='PENDING',revision=1)
pairs=[dict(site=v,requestId='QV1')]
file=dict(version=1,caseId=c,requests=pairs)
status=dict(caseId=c,sites=[v],grant='G2',active=True,purposes=['STATUS'],requestIds=['QV1'])
build='B1'
evidence=[dict(build=build,real=True,check=i,verified=True) for i in range(1,8)]
def one(k,**mods):return {**deepcopy(cases[k][0]['input']),**mods}
log=[]
def ok(test,memo):
    if not test:raise AssertionError(memo)
    log.append(memo)
def expand(result):
    if result.get('code')!='MATCH':return []
    return [dict(row,site=result['site'],code=result['code']) for row in result.get('posts',[result])]
def choose(r):
    item=D08(one('D08',post=r,caseId=r['caseId'],issued='A'+r['postId']))
    evidence=D09(one('D09',candidate=item['candidate'],basisFor=item['candidate'],version=item['version'],basisVersion=item['version'],facts=[r['basis']]))
    if evidence==hold:return hold
    preview=P01(dict(rows=[r],allowed=True,synthetic=True,preview=r))
    return D10(dict(item,previewRef=preview['previewRef'],basisFor=item['candidate'],basisVersion=r['seen'],person='U1',purpose='REPORT',facts='E1',evidenceVersion=1,qualified=r['qualified'],reasons=evidence['reasons'],type=r['type']))
def state(r):return r.get('state',r.get('code'))
def read(plan,args,**mods):
    return R08(one('R08',action=plan['action'],args=args,remaining=plan['remaining'],**mods))
user=D02(desk); g=D05(one('D05')); net=R02(one('R02')); route=R04(one('R04'))
budget=5; found=[]
for site,clue,rows,args in [(s,'URL',[post],dict(service=p,postId='17')),(v,user['clue'],videos,dict(alias='demo'))]:
    localGrant=g
    plan=D06(dict(localGrant,**net,clue=clue,site=site,remaining=budget))
    proposal=(P02 if site==s else P03)(dict(plan,**args))
    clean=R07(one('R07',network=site,permitted=site,args=proposal['args'],fields=list(args)))
    packet=read(plan,clean['args'],site=site,grantRecord=localGrant,ready=route['ready'],bound=site in localGrant['sites'])
    budget=packet['remaining']
    data=P01(dict(synthetic=True,allowed=True,rows=rows))
    if site==s:found.append(P04(dict(**packet['args'],**data)))
    else:
        r=P05(dict(action=plan['action'],**packet['args'],**data))
        found.extend(expand(r))
ok([r['postId'] for r in found]==['17','51','52'] and budget==3,'주소와 채널 검색에서 세 대상, 두 번 차감')
forms={}; questions=[]; targets={}
for row in found:
    pick=choose(dict(row,qualified=True,type=n,caseId=c,basis='NO_CONSENT',seen=row['version']))
    form=P06(dict(user,**{k:z for k,z in pick.items() if k not in user}))
    k=pick['postId']; forms[k]=form;targets[k]=pick
    questions.append(dict(first,answers={},target=pick['service']+'/'+k,common=form['common'],local=form['local']))
qs=D11(dict(targets=questions))['questions']
ok([sum(q['field']==f for q in qs) for f in ('capacity','description','timeRange')]==[1,1,2],'자격·설명 한 번, 시간대 두 번')
questions[0]['answers']=dict(capacity='SELF',kind=n,consent=False,ageAtCreation='ADULT')
questions[1]['answers']={k:z for k,z in answers.items() if k!='capacity'}
questions[2]['answers']=dict(position=v,medium='IMAGE')
attempts=[]; db={};entries=[]; previous={}; labels={'17':('QF','RF'),'51':('QV1','RV1'),'52':('QV2','RV2')}
for iteration in range(2):
    if iteration:questions[2]['answers']['timeRange']='00:35'
    filled=D11(dict(targets=questions,previous=previous))
    previous={t['target']:t for t in filled['targets']}
    for result in filled['targets']:
        k=result['target'].split('/')[-1]
        if labels[k][0] in db:continue
        form=forms[k]; r=targets[k]; q,receipt=labels[k]
        b=P07(dict(draft,service=r['service'],answers=result['answers'],postId=k,fields=form['common']+form['local'],formId=form['formId'],issued=q))
        if 'requestId' not in b:
            ok(k=='52' and b=={'state':'NEED_INPUT','missing':['timeRange'],'target':'VIDEO/52','write':False},'영상 52에 시간대만 누락, 요청 번호 없음')
            continue
        lock=dict(binding,site=r['site'],origin=r['site'].lower()+'.example',target=result['target'],answerVersion=result['answerVersion'],version=r['version'])
        a1=D12(one('D12',body=b,binding=lock,postVersion=r['version'],grantRecord=g))
        send=one('R09',body=b,current=lock,approval=a1,remaining=budget,postVersion=r['version'],grantRecord=g,attempted=q in db)
        sent=R09(send)
        budget=sent['remaining']; attempts.append({key:sent[key] for key in ['site','requestId']})
        ok(sent['calls']==1 and set(sent['args'])==set(body) and R09(dict(send,attempted=True))==stop,q+' 건별 승인 한 번과 재클릭 차단')
        inbox=one('P08',rows=[post] if r['site']==s else videos,site=r['site'],body=sent['args'],receipt=receipt)
        res=P08(inbox)
        db[q]=dict(owner=lock['account'],site=r['site'],body=sent['args'],reply=res['reply'])
        replay=P08(dict(inbox,previous=db[q]))
        ok(res['stored']==1 and replay==dict(reply=res['reply'],stored=0),q+' 재도착 저장 0회')
        card=D13(one('D13',entries=entries,attempts=attempts,response=R10(one('R10',attempt=sent['attempt'],site=r['site'],requestId=q,response=res['reply']))['response'],waiting=[item['target'] for item in filled['targets'] if item['missing']]))
        entries=card['entries']
    ok(len(entries)==2+iteration and len(db)==len(entries) and budget==1-iteration and card['waiting']==(['VIDEO/52'] if not iteration else []),'누적 접수 '+str(len(entries))+'건과 남은 한도 '+str(budget))
ok([e['receiptId'] for e in entries]==['RF','RV1','RV2'],'세 접수증 일치')
restored=D15(D15(card))
ok(len(restored['requests'])==3 and not restored['active'] and restored['remaining']==0,'세 건 카드에서 번호만 복원')
for stored,code in [(False,'NOT_FOUND'),(True,'PENDING')]:
    # 독립된 한 건을 발송한다. 탭 간 전달은 사건 파일 한 개뿐이다.
    sent=R09(one('R09'))
    receipt=P08(one('P08',body=sent['args']))['reply'] if stored else None
    lost=R10({k:sent[k] for k in ['attempted','site','requestId','attempt']}|dict(response=None))
    ok(lost['requests']==pairs and D07(one('D07',code=lost['state']))['write']==False,'결과 미상 재발송 금지')
    queued=D13(one('D13',attempts=[{k:sent[k] for k in ['site','requestId']}],response=None,**lost))
    ok(queued['entries']==[dict(pairs[0],code='UNKNOWN_OUTCOME',revision=0)],'유실 직후 접수증 없는 카드')
    changed=dict(body,requestId='QV1b')
    ok(R09(one('R09',body=changed,approval=D12(one('D12',body=changed)),unresolved=[sent['attempt']]))==stop,'미결 중 새 번호 차단')
    if stored:
        busy=dict(account='U1',site=sent['site'],service=v,postId=sent['args']['postId'])
        ok(P08(one('P08',body=changed,pendingTargets=[busy]))==dict(code='IN_PROGRESS',stored=0),'서버 미결 중 다른 번호 차단')
    exported=D15(queued)
    ok(exported==dict(file=file),'저장 파일의 필드와 미결 번호')
    restored=D15(exported)
    pair=restored['requests'][0]
    fresh=D05(dict(status,caseId=restored['caseId'],sites=[pair['site']],requestIds=[pair['requestId']],agree=True))
    recovery=one('R11',requests=restored['requests'],caseId=restored['caseId'],newGrant=fresh,**pair)
    plan=R11(recovery)
    scope=dict(plan,restored=restored['restored'],remaining=restored['remaining'],caseId=restored['caseId'],grantRecord=fresh,spent=[])
    r=R08(one('R08',**scope))
    ok(r==dict(remaining=0,calls=1,statusReads=0,spent=['G2'],args={'requestId':'QV1'}),'조회 한 번 뒤 위임 소진')
    ok(R11(dict(recovery,spent=r['spent']))==stop and R08(one('R08',**dict(scope,spent=r['spent'])))==stop,'같은 위임 재사용 차단')
    ok(R08(one('R08',**dict(scope,args={'requestId':'QV2'})))==stop,'조회 직전 번호 변조 차단')
    got=P10(one('P10',site=scope['site'],record=receipt,**r['args']))
    ok(got['code']==code and bool(got.get('receiptId'))==stored,'저장 '+('후' if stored else '전')+' 유실 시 원번호 조회')
    if stored:
        restoredCard=D13(one('D13',attempts=restored['requests'],entries=[],response=got,waiting=[]))
        ok(restoredCard['entries']==[reply],'새 탭에서 실제 회신만 표시')
    else:ok(D13(one('D13',attempts=restored['requests'],response=None,requests=[pair],lookupCode=got['code']))['state']=='VERIFY_ACCOUNT','미발견을 접수증으로 오인하지 않음')
for changes in [dict(login=False),dict(fresh=False),dict(newGrant=g),dict(newGrant=dict(status,caseId='X')),dict(requestId='NEW'),dict(site=s),dict(retry=True),dict(retry=True,sameTab=True,history='NOT_FOUND'),dict(retry=True,sameTab=True,history='LOOKUP_FAILED',retries=1)]:
    ok(R11(dict(recovery,**changes))==stop,'조회 차단 '+str(changes))
ok(R11(dict(recovery,retry=True,sameTab=True,history='LOOKUP_FAILED'))==dict(plan,retries=1),'같은 탭의 확인된 조회 실패에만 추가 1회')
new=P10(one('P10',record=P09(one('P09',transition='NEED_INFO',authorized=True,record=reply))))
card=D13(one('D13',entries=entries,response=new,waiting=[]))
late=D13(one('D13',entries=card['entries'],response=reply,waiting=[]))
ok(card==late and new['receiptId']=='RV1' and new['revision']==2,'늦은 수신 무시와 보완 중 접수증 유지')
for k in binding:ok(R09(one('R09',current=dict(binding,**{k:'other'})))==stop,'승인 불일치 '+k)
for change in [dict(remaining=0),dict(active=False),dict(attempted=True),dict(body=dict(body,postId='52')),dict(body=dict(body,requestId='NEW'),attempted=True)]:
    ok(R09(one('R09',**change))==stop,'쓰기 차단 '+str(change))
for k in ['manifest','discovery','execute','active','ready','bound']:ok(R08(one('R08',**{k:False}))==stop,'읽기 차단 '+k)
for field in ['answer','key','session','grant','approval']:
    bad=dict(body,**{field:'marker'})
    ok(R08(one('R08',args=dict(alias='demo',**{field:'marker'})))==stop and R09(one('R09',body=bad,approval=dict(approval,body=bad)))==stop and P08(one('P08',body=bad))['stored']==0,'전달 금지 '+field)
for k in ['keyReady','direct']:ok(not R04(one('R04',**{k:False})).get('ready'),'AI 설정 오류 '+k)
ok(R04(one('R04',mode='DEFAULT',keyReady=False))['ready'] and not R04(one('R04',peerChange=True)).get('ready'),'기본 경로 선택과 외부 변경 거부')
for service,reason,fid,basis,aa in [(p,'IMPERSONATION','F2','FALSE_BIO',dict(displayName='demo',profile='17',capacity='SELF')),('PHOTO','IMPERSONATION','I2','FALSE_ACCOUNT',dict(userName='demo',profile='17',capacity='SELF')),('PHOTO',n,'I1','NO_CONSENT',dict(subject='SELF',relationship='SELF',position='PHOTO')),(v,'SYNTHETIC','Y1','CHANGE_DESCRIPTION',dict(answers,change='합성 장면'))]:
    site=v if service==v else s
    chosen=choose(dict(post,code='MATCH',caseId=c,qualified=True,seen=post['version'],service=service,site=site,type=reason,basis=basis))
    f=P06(dict(chosen,region='US',subject=a,intimate=True))
    b=P07(dict(draft,service=service,postId=chosen['postId'],type=reason,fields=f['common']+f['local'],formId=f['formId'],answers=aa,issued='QX'))
    ok(b['formId']==fid and P08(one('P08',site=site,rows=[chosen],body=b))['stored']==1,fid+' '+reason+' 양식과 접수')
    ok(choose(dict(post,code='MATCH',caseId=c,qualified=True,seen=post['version'],service=service,site=site,type=reason,basis='ONLY_NAME'))==hold,'이름만 있는 '+fid+' 보류')
ok(P07(dict(draft,answers=dict(answers,timeRange='00:65')))['state']=='INVALID','초 범위 오류')
ok(P07(dict(draft,directOnly=True))['write']==False,'직접 제출')
ok(P08(one('P08',previous=dict(owner='U1',site=v,body=body,code='IN_PROGRESS')))==dict(code='IN_PROGRESS',stored=0),'진행 중 접수증 생성 금지')
ok(P10(one('P10',record=None))==P10(one('P10',account='U2')),'타인과 미발견 동일 응답')
ok(P10(one('P10',available=False))['code']=='LOOKUP_FAILED','조회 장애 구별')
for k in ['facts','caseId','person','purpose','type']:
    sep=D11(dict(targets=[first,dict(second,**{k:'other'})]))
    ok('description' in sep['targets'][1]['missing'],'설명 공유 불가 '+k)
ok(D15(dict(file=dict(file,requests=pairs+pairs)))==invalid and D15(dict(file=dict(file,requests=pairs+[dict(pairs[0],site=s)])))['remaining']==0,'복원 쌍 구분')
for k in ['source','weights','data','separate','criteria','compatible']:
    gate=K05(one('K05',**{k:False}))
    ok(K02(one('K02',ready=gate['ready']))['state']=='HOLD' and K03(one('K03',ready=gate['ready']))==hold and K04(one('K04',ready=gate['ready']))=={'code':'HOLD'},'대조 비활성 '+k)
for verdict,answer in [('no_match','NO_MATCH'),('error','ERROR'),('human_review','HOLD')]:
    ok(K04(one('K04',comparison=dict(verdict=verdict)))==dict(code=answer),'내부 위치 비공개 '+verdict)
ok(K02(one('K02',source='COPY'))['state']=='HOLD','사본 얼굴 재사용 차단')
for kind,action,request,alias in [('HASH','submit_hash','QH1','H1'),('PROTECT','protect','QP1','T1'),('CANCEL','cancel','QC1','Z1')]:
    k,f={'HASH':('P11',P11),'PROTECT':('P12',P12),'CANCEL':('P14',P14)}[kind]
    b=f(one(k,site=s,type='SYNTHETIC',issued=request,ref=alias))
    lock=dict(binding,origin='social.example',site=s,purpose=kind,action=action,target=alias)
    permission=D05(dict(grant,agree=True,purposes=[kind]))
    au=D12(one('D12',binding=lock,body=b,grantRecord=permission))
    sent=R09(one('R09',current=lock,approval=au,grantRecord=permission,body=b))
    rec=P15(one('P15',args=sent['args'],site=s,registered=kind=='CANCEL',recordSite=s,recordRef=alias))['reply']
    ok(rec['requestId']==request and set(sent['args'])=={'kind','ref','requestId'},kind+' 별도 승인과 전송')
ok(not P10(one('P10',record=rec,site=s,requestId='QC1'))['enabled'],'해지한 Z1의 조회')
ok(P13(one('P13',enabled=True))['write'] is False and P13(one('P13',enabled=False))['state']=='STOP','알림 자동 신고 차단과 해지 후 알림 폐기')
gate=K05(one('K05'))
alias=K02(one('K02',ready=gate['ready']))
faceGrant=D05(dict(grant,agree=True,purposes=[alias['purpose']]))
search=D06(dict(faceGrant,site=s,remaining=1,clue='PAST',ready=True,**net))
query=read(search,{'ref':alias['ref']},site=s,grantRecord=faceGrant)
job=K03(one('K03',verified=query['args']['ref']=='T1',ready=gate['ready']))
res=K04(one('K04',site=job['site'],**job['items'][0]))
ok(choose(dict(res,qualified=True,type=n,basis='NO_CONSENT',seen=2,caseId=c))==target and not {'job','items','ref'}.intersection(res),'대조에서 얻은 공개 위치와 별개 진술의 결합')
ok(P07(dict(draft,fields=[],answers={}))==dict(state='INVALID',write=False),'양식 조건 제거 차단')
ok(P07(dict(draft,formId='F2'))==dict(state='INVALID',write=False),'신고 사유와 다른 양식 차단')
ok(P11(one('P11',type='IMPERSONATION'))['state']=='STOP','사칭에 사본 지문 사용 차단')
ok(D05(dict(status,agree=True,requestIds=['QV1','QV2']))==dict(active=False),'상태 조회에 여러 번호 혼합 금지')
ok(D06(one('D06',clue='URL',purposes=['PUBLIC'],ready=False))['action']=='get_post_public','대조가 꺼져도 주소 조회 가능')
ok(D06(one('D06',clue='PAST',purposes=['FACE_PAST'],ready=False))['state']=='REPLAN','미준비 대조 계획 중단')
ok(P04(dict(alias='demo',rows=[dict(post,alias='demo')]+videos))['posts']==[dict(post,alias='demo')],'소셜 계정 검색에서 영상 제외')
ok(P05(dict(action='get_post_public',postId='51',rows=videos))['posts']==videos[:1],'직접 입력한 영상만 조회')
start=D01(one('D01')); chat=D17(one('D17'))
loaded=R03(one('R03',networks=R01(one('R01'))['networks']))
ok(loaded['network']==s and start['caseId']==c,'매니페스트와 새 상담')
delegate=R05(one('R05',start=net['start'],ready=route['ready'],**chat))
ok(delegate['delegate']=='Planner' and D06(one('D06',clue=delegate['clue']))['action']=='lookup_profile','모델 응답에 따라 계정 경로 선택')
ok(D06(one('D06',clue=D04(one('D04'))['clue']))['action']=='get_post_public','주소 정제 뒤 공개 글 동작 선택')
ok(P02(one('P02',action='lookup_profile',alias=D03(one('D03'))['alias']))['args']==dict(alias='demo'),'캡처 확인한 별명만 사용')
ok(R09(one('R09',active=D16(one('D16'))['active']))==stop,'철회된 승인으로 쓰기 차단')
ok(R08(one('R08',remaining=R06(one('R06'))['remaining']))['remaining']==0,'한도 마지막 1회')
ok(D13(one('D13',entries=[reply],response=dict(reply,revision=3,receiptId='ZZZ')))==invalid,'접수증 교체 금지')
ok(D14(one('D14',code=new['code']))['next']=='PREPARE_SUPPLEMENT','보완은 기존 글에서 처리')
ok(not F02(one('F02',integrated=F01(one('F01',real=False))['integrated']))['ready'],'모의 결과로 실제 규격 통과 금지')
ok(not F03(one('F03',ready=F02(one('F02',officialPass=False))['ready']))['handoff'],'규격 미통과 상태에서 인계 금지')
for mode in ['DEFAULT','BYOK']:
    settings=D17(one('D17',settings=dict(mode=mode,provider='model.example',model='demo')))
    path=R04(one('R04',**settings['settings'],keyReady=mode=='BYOK'))
    for site,peer,tool,rows in [(s,P02,P04,[dict(post,alias='demo')]),(v,P03,P05,videos)]:
        def allowance(step):
            estimate=R05(one('R05',checkBudget=True,remoteStep=step in [2,3],projected=dict(depth=2,remote=int(step>=2),agent=step,parallel=1,seconds=step),chain=['DESK',site]))
            return R06(one('R06',**estimate))
        out=R05(one('R05',**chat,ready=path['ready'],budgetAllowed=allowance(1)['allowed'],start=net['start']))
        plan=D06(dict(g,**net,site=site,clue=out['clue'],remaining=allowance(2)['remaining']))
        cmd=peer(dict(plan,alias='demo'))
        allowed=R07(one('R07',network=site,permitted=site,args=cmd['args']))
        readout=R08(one('R08',site=site,action=cmd['action'],args=allowed['args'],grantRecord=g,remaining=allowance(3)['remaining']))
        data=tool(dict(**readout['args'],action=cmd['action'],rows=rows))
        ans=R05(one('R05',**chat,ready=path['ready'],budgetAllowed=allowance(4)['allowed'],toolCode=data['code'],modelAnswer={'reply':str(len(data['posts']))+'건 확인'}))
        ok(D17(one('D17',**ans))['display']==str(len(rows))+'건 확인',mode+' '+site+' 도구 결과와 최종 표시')
orig=D11(dict(targets=[first]))['targets'][0]
modified=D11(dict(targets=[dict(first,answers=dict(answers,timeRange='00:13'))],previous={orig['target']:orig}))['targets'][0]
reverted=D11(dict(targets=[first],previous={orig['target']:modified}))['targets'][0]
ok(reverted['answerVersion']==3 and R09(one('R09',current=dict(binding,answerVersion=reverted['answerVersion'])))==stop,'원래 답으로 되돌려도 승인 부활 금지')
for k,val in [('depth',5),('agent',13)]:
    limits=one('R06')['limits']
    estimate=R05(one('R05',checkBudget=True,projected=dict(limits,**{k:val}),chain=['DESK',s]))
    refusal=R06(one('R06',**estimate))
    answer=R05(one('R05',budgetAllowed=False,budgetState=refusal['state']))
    ok(answer['calls']==0 and D17(one('D17',state=answer['state']))=={'display':'OVER_BUDGET'},k+' 초과 화면 표시')
ok(P14(one('P14',site=s,confirmation=P10(one('P10',site=s,record=rec,requestId='QC1'))))=={'state':'CLOSED'},'해지 원번호와 등록 번호 일치')
notice=P13(one('P13'))
ok(D06(dict(g,available=sites,remaining=1,**notice))['action']=='get_post_public','알림에서 공개 재조회만 허용')
ok(expand(dict(code='EMPTY',posts=videos))==[] and expand(dict(code='MATCH',site=v,posts=[dict(post,site=s,code='HOLD')]))[0]['site']==v,'목록 결과 코드와 상위 사이트 우선')
# 작업 간 전달 시험. 송신 결과에서 연결표가 허용한 필드만 투영한다.
edges={(e['sender'],e['receiver']):e for e in json.loads((root/'연결.json').read_text())['edges']}
visited=set()
for ticket in cases:
    contract=json.loads((root/'작업별'/(ticket+'.json')).read_text())
    for e in contract['incoming']+contract['outgoing']:
        if edges.get((e['sender'],e['receiver']))!=e:raise AssertionError(('연결표와 작업 명세가 다릅니다',e['sender'],e['receiver']))
def gateInput(k,gate,**local):
    values=one(k,**local)
    for key in ('ready','module','modelVersion'):values.pop(key,None)
    return dict(values,**wire('K05',k,gate))
def wire(a,b,payload):
    fields=edges[a,b]['fields']
    value={k:deepcopy(payload[k]) for k in fields if k in payload}
    if not value:raise AssertionError((a,b,fields,payload))
    visited.add((a,b))
    return value
def delivery(sender,packet,sent):
    incoming=wire('R09','R10',sent)
    if packet is None:incoming['response']=None
    else:
        obj=wire(sender,'R10',packet)
        incoming['response']=obj.get('reply',obj)
    return R10(incoming)
def cardFrom(out,sent):
    pair=wire('R09','D13',sent)
    return D13(dict(caseId=c,sites=[pair['site']],attempts=[pair],entries=[],waiting=[],accountVerified=True,**wire('R10','D13',out)))
def forecast(remote,used,cap=6,restored=False):
    plan=R05(dict(checkBudget=True,remoteStep=remote,chain=['DESK',v],projected=dict(agent=1,depth=2,parallel=1,seconds=1,remote=used)))
    return R06(dict(**wire('R05','R06',plan),limits=dict(agent=12,depth=4,parallel=2,seconds=60,remote=cap),restored=restored))
def reportGrant(purposes,sites):
    return D05(dict(agree=True,grant='G-R',caseId=c,sites=sites,purposes=purposes,requestIds=['QV1'] if purposes==['STATUS'] else []))
record=reportGrant(['REPORT'],[v])
available=P01(dict(rows=videos,allowed=True,synthetic=True))
platform=P05(dict(action='lookup_profile',alias='demo',**wire('P01','P05',available)))
listing=D08(dict(**wire('P05','D08',platform),caseId=c,rows=[],issuedList=['A51','A52'],active=True))
ok([z['candidate'] for z in listing['results']]==['A51','A52'],'목록 실제 인계와 후보 번호 순서')
hit=listing['results'][0]
statement=dict(id='E1',targets=['VIDEO/51','VIDEO/52'],denied=True,private=True,revision=1)
source=D02(dict(desk,person='U1',statement=statement))
public=wire('P05','D09',platform)
basis=D09(dict(**wire('D08','D09',hit),**wire('D02','D09',source),site=public['site'],publication=public['posts'][0]))
picture=P01(dict(rows=videos,allowed=True,synthetic=True,preview=videos[0]))
selection=D10(dict(**wire('D08','D10',hit),**wire('P01','D10',picture),type=n,**wire('D09','D10',basis)))
form=P06(dict(**wire('D10','P06',selection),region='US',subject=a))
siteInput=wire('D10','D11',selection)
questionRow=dict(siteInput,target=siteInput['service']+'/'+siteInput['postId'],answers=answers,**wire('P06','D11',form))
filled=D11(dict(targets=[questionRow]))
spec=wire('P06','P07',form)
drafted=P07(dict(**wire('D10','P07',selection),answers=wire('D11','P07',filled)['targets'][0]['answers'],fields=spec['common']+spec['local'],formId=spec['formId'],verified=True,directOnly=False,issued='QV1'))
def context(dest,permission):
    selected=wire('D10',dest,selection)
    values=wire('D11',dest,filled)['targets'][0]
    assert values['target']==selected['service']+'/'+selected['postId'] and values['type']==selected['type']
    origin=selected['site'].lower()+'.example'
    gr=wire('D05',dest,permission)
    ctx=dict(caseId=selected['caseId'],site=selected['site'],account='U1',origin=origin,session='S1',grant=gr['grant'],purpose='REPORT',action='report',target=values['target'],version=selected['version'],reason=selected['type'],answerVersion=values['answerVersion'])
    return ctx,gr
def approve(permission):
    ctx,gr=context('D12',permission)
    return D12(dict(binding=ctx,body=wire('P07','D12',drafted),grantRecord=gr,approved=True,sent=False,active=gr['active'],restored=False,postVersion=ctx['version']))
def transmit(permission,authorized,latest=hit,pending=None):
    ctx,gr=context('R09',permission)
    auth=wire('D12','R09',authorized)
    item=wire('D08','R09',latest)
    assert item['key']==[ctx['caseId'],ctx['site'],*ctx['target'].split('/')]
    return R09(dict(**wire('R06','R09',forecast(True,1)),restored=False,active=gr['active'],approval=auth,current=ctx,postVersion=item['version'],body=drafted,grantRecord=gr,unresolved=[] if pending is None else pending,attempted=False))
authorized=approve(record)
sent=transmit(record,authorized)
ok(sent['calls']==1 and sent['args']==body,'근거 판정부터 전송 한 번')
for purpose,site in [('STATUS',v),('REPORT',s),('PUBLIC',v)]:
    bad=reportGrant([purpose],[site])
    ok(approve(bad)==stop and transmit(bad,authorized)==stop,site+' '+purpose+' 범위 변경 시 승인과 전송 중단')
ok(transmit(record,authorized,dict(hit,version=2))==stop,'후보 버전 변경을 감지해 승인 폐기')
def inboxFrom(pending):
    b=wire('R09','P08',sent)['args']
    return P08(dict(body=b,**wire('P01','P08',available),site=v,account='U1',verified=True,previous=None,receipt='RV1',pendingTargets=pending))
stored=inboxFrom([])
good=delivery('P08',stored,sent)
ok(cardFrom(good,sent)['entries']==[reply],'정상 응답 카드')
denied=delivery('P08',inboxFrom([dict(site=v,account='U1',service=v,postId='51')]),sent)
refusal=cardFrom(denied,sent)
ok(refusal['state']=='REJECTED' and not refusal['entries'] and refusal['code']=='IN_PROGRESS','명시적인 진행 중 회신은 유실과 구분')
ok(D17(dict(public=True,**wire('D13','D17',refusal)))['display']=='REJECTED','진행 중 회신 표시')
lost=delivery('P08',None,sent)
missingCard=cardFrom(lost,sent)
ok(missingCard['entries'][0]['code']=='UNKNOWN_OUTCOME' and 'receiptId' not in missingCard['entries'][0],'응답 단절은 번호만 보존')
retained=wire('R10','R09',lost)
ok(transmit(record,authorized,pending=[retained['attempt']])==stop and transmit(record,authorized,pending=retained['requests'])==stop,'완전한 미결과 범위 유실 모두 재전송 차단')
saved=D15(wire('D13','D15',missingCard))
again=D15(saved)
ok(saved['file']==file and again['remaining']==0 and again['restored'],'파일에는 승인·원본·계정 없음')
for dest in ('D12','R09'):
    locked=wire('D15',dest,again)
    check=one(dest,**locked)
    ok((D12 if dest=='D12' else R09)(check)==stop,'새 탭의 '+dest+' 잠금')
ok(forecast(True,1,restored=wire('D15','R06',again)['restored'])['state']=='OVER_BUDGET','복원 한도 잠금')
rest=wire('D15','D05',again)
pair=rest['requests'][0]
def newStatus(i):
    return D05(dict(caseId=rest['caseId'],agree=True,sites=[pair['site']],requestIds=[pair['requestId']],purposes=['STATUS'],grant=i))
def recover(i,history='UNKNOWN',retries=0,spent=None):
    g=newStatus(i)
    plan=R11(dict(**wire('D15','R11',again),**pair,newGrant=wire('D05','R11',g),spent=spent or [],login=True,fresh=True,retry=history=='LOOKUP_FAILED',sameTab=history!='UNKNOWN',history=history,retries=retries))
    if plan==stop:return stop
    packet=R08(dict(**wire('R11','R08',plan),**wire('D15','R08',again),caseId=c,grantRecord=wire('D05','R08',g),spent=spent or [],active=True,manifest=True,discovery=True,execute=True,bound=True,ready=True))
    return packet,plan['retries']
packet,retries=recover('G2')
spent=wire('R08','R11',packet)['spent']
def lookup(record,available=True):
    return P10(dict(available=available,account='U1',owner='U1',site=pair['site'],record=record,**wire('R08','P10',packet)['args']))
def readcard(got):
    content=wire('P10','D13',got)
    q=dict(site=pair['site'],**wire('R08','D13',packet)['args'])
    result=wire('D15','D13',again)
    args=dict(caseId=result['caseId'],attempts=result['requests'],accountVerified=True,sites=[q['site']],entries=[],waiting=[])
    if 'receiptId' in content:return D13(dict(args,response=content))
    return D13(dict(args,requests=[q],lookupCode=content['code']))
notfound=lookup(None)
ok(readcard(notfound)['state']=='VERIFY_ACCOUNT' and recover('G3',wire('P10','R11',notfound)['code'],retries,spent)==stop,'미발견은 계정과 번호 확인만 안내')
failed=lookup(None,False)
history=wire('P10','R11',failed)['code']
ok(readcard(failed)['state']=='RETRY_CHECK','일시 장애만 재시도 여부 확인')
packet,retries=recover('G3',history,retries,spent)
ok(retries==1 and recover('G4',history,retries,wire('R08','R11',packet)['spent'])==stop,'두 번째 재시도 차단')
update=P09(dict(original=sent['args'],record=wire('P08','P09',stored)['reply'],authorized=True,transition='NEED_INFO',service=v,postId='51',missing=['description']))
notice=readcard(lookup(wire('P09','P10',update)))
entry=wire('D13','D14',notice)['entries'][0]
ok(D14(dict(**pair,entry=entry))['next']=='CONFIRM_TARGET','복원한 탭에서 글 위치 재확인')
ok(D14(dict(**pair,entry=entry,target='VIDEO/51'))==dict(next='PREPARE_SUPPLEMENT',target='VIDEO/51',missing=['description'],write=False),'보완 항목 이름만 원래 글 화면으로 인계')
for cap in [0,6]:
    internal=forecast(False,0,cap)
    ok(internal['allowed'] and R08(one('R08',**wire('R06','R08',internal)))==stop,'내부 견적의 원격 호출권 0')
ok(forecast(True,1,0)['state']=='OVER_BUDGET' and forecast(True,6)['remaining']==1,'원격 0회와 마지막 1회')
for sender in ['P04','P05']:
    empty=R05(one('R05',toolCode=wire(sender,'R05',dict(code='EMPTY'))['code']))
    ok(D07(one('D07',**wire('R05','D07',empty)))['state']=='REPLAN',sender+' 빈 결과 재계획')
gateHash=K05(one('K05',module='HASH',copyValidation=True,separate=False))
gateFace=K05(one('K05',separate=False))
ok('ref' in K01(gateInput('K01',gateHash)) and K02(gateInput('K02',gateFace))['state']=='HOLD','얼굴 보류 중 지문 독립 처리')
# 공개 대화와 양쪽 플랫폼에서 입력·조회·재계획
start=D01(one('D01'))
subject=D02(dict(desk,**wire('D01','D02',start)))
elig=wire('D02','D05',subject)
rightsTab=D05(dict(grant,agree=elig['subject']==a,**elig))
ok(wire('D01','D15',D01(one('D01',resume=True)))['route']=='RESTORE' and D15(saved)['restored'],'이어 보기 선택 시에만 파일 복원')
ok(P06(dict(**wire('D02','P06',subject),site=s,service=p,type=n,qualified=True))['formId']=='F1','당사자와 사적 이미지 확인 답 전달')
ok(D09(one('D09',**wire('D02','D09',subject)))['reasons']==[n],'진술에 포함한 근거만 채택')
setting=D17(one('D17',settings=dict(mode='DEFAULT')))
router=R04(one('R04',**wire('D17','R04',setting)['settings']))
ok(wire('R04','D17',router)==dict(route='DEFAULT',ready=True),'설정 연결 확인 표시')
reset=R04(one('R04',settingsChanged=True))
ok(D17(one('D17',**wire('R04','D17',reset)))['display']=='RESET','공급자 변경 안내')
for k,f in [('D12',D12),('R09',R09)]:
    ok(f(one(k,**wire('R04',k,reset)))==stop,'설정 변경으로 중단 '+k)
networkRows=[dict(name='DESK',front_man='Intake',hocon='desk.json'),dict(name=s,front_man='SocialAgent',hocon='social.json'),dict(name=v,front_man='VideoAgent',hocon='video.json')]
manifest=R01(one('R01',networks=networkRows))
engine=R02(one('R02',front=wire('R01','R02',manifest)['networks'][0]['front_man']))
chatMsg=wire('D17','R05',D17(one('D17')))
decision=R05(one('R05',**chatMsg,**wire('R02','R05',engine),**wire('R04','R05',router),budgetAllowed=wire('R06','R05',forecast(False,0))['allowed']))
method=wire('R05','D06',decision)
clue=wire('D02','D06',subject)
account=wire('D03','D06',D03(one('D03')))
direct=wire('D04','D06',D04(one('D04')))
ok(method['delegate']=='Planner' and method['clue']==account['clue']==clue['clue'],'내부 위임과 사용자 확인 단서 일치')
planning=dict(**clue,**wire('D05','D06',rightsTab),**wire('R02','D06',engine),remaining=2)
socialRows=P01(dict(rows=[dict(post,alias='demo')],allowed=True,synthetic=True))
for dest,adapter,adapt,lookupId,search,source,query in [(s,'P02',P02,'P04',P04,socialRows,direct),(v,'P03',P03,'P05',P05,available,account)]:
    policy=wire('D05','R03',rightsTab)
    host='https://'+dest.lower()+'.example'
    peer=R03(one('R03',**wire('R01','R03',manifest),origin=host,approved=host,requested=dest,consent=policy['active'] and dest in policy['sites']))
    definition=wire('R03','R02',peer)
    published=next(row for row in networkRows if row['name']==definition['network'])
    ok(definition['definition']==published['hocon'] and R02(one('R02',front=published['front_man'],agents=[published['front_man']],references=[]))['start']==published['front_man'],dest+' 협력 사이트 정의 검사')
    plan=D06(dict(planning,**dict(query,site=dest)))
    command=adapt(dict(query,**wire('D06',adapter,plan)))
    args=wire(adapter,'R07',command)['args']
    clean=R07(dict(**wire('R03','R07',peer),permitted=dest,fields=list(args),args=args,freeText=False))
    route=wire('D06','R08',plan)
    publicRead=R08(dict(one('R08'),**{**route,**wire('R07','R08',clean),**wire('R06','R08',forecast(True,1,2))},grantRecord=wire('D05','R08',rightsTab)))
    queryArgs=wire('R08',lookupId,publicRead)['args']
    data=search(dict(**queryArgs,action=route['action'],**wire('P01',lookupId,source)))
    if dest==s:
        discovered=D08(dict(caseId=c,active=True,post=wire('P04','D08',data),rows=[],issued='A17'))
        ok(discovered['key']==[c,s,p,'17'],'공개 주소로 찾은 소셜미디어 위치')
    else:ok(data['posts']==videos,'동영상 플랫폼 계정 검색')
    outcome=R05(one('R05',toolCode=wire(lookupId,'R05',data)['code'],modelAnswer=dict(reply='후보 확인')))
    ok(D17(dict(public=True,**wire('R05','D17',outcome)))['display']=='후보 확인',dest+' 결과 표시')
    empty=search(dict(action=route['action'],rows=[],**queryArgs))
    fallback=D07(one('D07',**wire(lookupId,'D07',empty),tried=[dest]))
    changed=D06(dict(planning,**wire('D07','D06',fallback)))
    ok(changed['site']!=dest,dest+' 빈 결과 뒤 다음 사이트')
missingDraft=P07(one('P07',answers=second['answers'],postId='52'))
promptAgain=wire('P07','D11',missingDraft)['missing']
questions=D11(dict(targets=[first,second]))
ok(questions['questions']==[dict(field='timeRange',targets=['VIDEO/52'])] and 'timeRange' in promptAgain,'공통 답을 반영한 뒤에도 누락한 시간만 질문')
pendingInfo=wire('P07','D13',missingDraft)
waitingCard=D13(one('D13',waiting=['VIDEO/52'] if pendingInfo['missing'] else []))
ok(waitingCard['waiting']==['VIDEO/52'],'미발송 대기와 미결 분리')
initialLookup=P10(one('P10',record=wire('P08','P10',stored)['reply']))
done=P09(dict(record=initialLookup,authorized=True,transition='RESOLVED'))
transition=wire('P09','P08',done)
activePending=transition['code'] in ['PENDING','NEED_INFO']
ok(not activePending and transition['requestId']==initialLookup['requestId'] and P08(one('P08',body=dict(body,requestId='QV3'),receipt='RV3',pendingTargets=[]))['stored']==1,'종결 후 새 명시적 접수의 미결 잠금 해제')
resolved=wire('P10','R09',initialLookup)
left=[r for r in [retained['attempt']] if not (resolved.get('receiptId') and all(r[k]==resolved[k] for k in ['site','requestId']))]
ok(not left,'소유자 조회가 확인한 원번호만 미결에서 제거')
lookupOnly=D07(one('D07',code=wire('R10','D07',lost)['state']))
ok(wire('D07','R11',lookupOnly)['state']=='LOOKUP_ONLY' and R11(one('R11',**wire('R10','R11',lost)))['statusReads']==1,'유실은 조회로만 인계')
# 대조 모듈과 등록부
def consent(permission,dest,purpose):
    record=wire('D05',dest,permission)
    return record.get('active',True) and purpose in record['purposes']
hashGrant=reportGrant(['HASH'],[s])
protectGrant=reportGrant(['PROTECT'],[s])
cancelGrant=reportGrant(['CANCEL'],[s])
noticeGrant=reportGrant(['NOTICE'],[s])
faceGrant=reportGrant(['FACE_PAST'],[s])
faceGate=K05(one('K05'))
face=K02(gateInput('K02',faceGate,consented=consent(faceGrant,'K02','FACE_PAST')))
past=wire('K02','D06',face)
lookupPlan=D06(dict(**wire('D05','D06',faceGrant),site=s,clue='PAST',ready=faceGate['ready'],remaining=1,available=sites))
facePacket=R08(one('R08',**wire('D06','R08',lookupPlan),args=dict(ref=past['ref']),grantRecord=faceGrant))
key=wire('R08','K03',facePacket)['args']['ref']
match=K03(gateInput('K03',faceGate,verified=key=='T1',items=wire('P01','K03',socialRows)['rows']))
job=wire('K03','K04',match)
inside=job['items'][0]
location=K04(gateInput('K04',faceGate,site=job['site'],**inside,bound=inside in wire('P01','K04',socialRows)['rows']))
ok(D08(one('D08',post=wire('K04','D08',location)))['key']==[c,s,p,'17'],'탭의 대조 결과를 위치와 연결')
hashRef=K01(gateInput('K01',gateHash,consented=consent(hashGrant,'K01','HASH')))
hashPlan=D06(dict(**wire('D05','D06',hashGrant),site=s,clue='COPY',type=n,remaining=1,available=sites))
hashDraft=P11(one('P11',**wire('D06','P11',hashPlan),**wire('D02','P11',subject),**wire('K01','P11',hashRef),consented=consent(hashGrant,'P11','HASH')))
protection=K02(one('K02',purpose='PROTECT',consented=consent(protectGrant,'K02','PROTECT')))
person=D02(dict(desk,type='SYNTHETIC',types=[n,'SYNTHETIC']))
protectDraft=P12(one('P12',site=s,**wire('D02','P12',person),**wire('K02','P12',protection),consented=consent(protectGrant,'P12','PROTECT')))
def registry(k,draft,permission,action,active):
    b=wire(k,'D12',draft)
    lock=dict(binding,site=s,origin='social.example',purpose=b['kind'],action=action,target=b['ref'],grant=permission['grant'])
    approved=D12(one('D12',binding=lock,body=b,grantRecord=wire('D05','D12',permission)))
    sent=R09(one('R09',current=lock,approval=approved,body=b,grantRecord=wire('D05','R09',permission)))
    result=P15(one('P15',args=wire('R09','P15',sent)['args'],site=s,recordSite=s,recordRef=b['ref'],registered=active,receipt='R'+b['requestId'][1:]))
    ok(delivery('P15',result,sent)['response']==result['reply'],action+' 원번호 연결')
    checked=P10(one('P10',site=s,requestId=b['requestId'],record=wire('P15','P10',result)['reply']))
    return checked,sent
fingerprint,_=registry('P11',hashDraft,hashGrant,'submit_hash',False)
ok('registration' not in fingerprint,'지문 처리 결과로 보호 등록 생성 금지')
registration,_=registry('P12',protectDraft,protectGrant,'protect',False)
notifyArgs=dict(**wire('P10','P13',registration),notice=dict(site=s,service=p,postId='17'),consented=consent(noticeGrant,'P13','NOTICE'))
notification=P13(one('P13',**notifyArgs))
ok(D06(dict(planning,**wire('P13','D06',notification)))['action']=='get_post_public','알림에서는 공개 재조회만 허용')
cancelArgs=dict(**wire('P10','P14',registration),consented=consent(cancelGrant,'P14','CANCEL'))
cancellation=P14(one('P14',**cancelArgs))
cancelled,sentCancel=registry('P14',cancellation,cancelGrant,'cancel',True)
noReply=delivery('P15',None,sentCancel)
for dest,func,field,data in [('P13',P13,'cancelling',notifyArgs),('P14',P14,'pending',cancelArgs)]:
    info=wire('R10',dest,noReply)
    stillPending=info['state']=='UNKNOWN_OUTCOME' and info['requests']==[dict(site=s,requestId=sentCancel['requestId'])]
    ok(func(one(dest,**data,**{field:stillPending}))['state']=='STOP',dest+' 해지 미확정 중 중단')
ok(P14(one('P14',site=s,confirmation=wire('P10','P14',cancelled)))['state']=='CLOSED','등록 번호와 해지 번호 확인')
withdraw=D16(one('D16',**wire('D05','D16',rightsTab)))
for k,f in [('D12',D12),('R08',R08),('R09',R09)]:
    ok(f(one(k,**wire('D16',k,withdraw)))==stop,k+' 철회 이후 중지')
for k,f in [('K01',K01),('K02',K02)]:
    ok(f(one(k,consented='ref' not in wire('D16',k,withdraw)['cleared']))['state']=='HOLD',k+' 철회 이후 참조 폐기')
evidenceCard=wire('D13','F01',waitingCard)
evidenceStatus=wire('P10','F01',initialLookup)
evidenceSent=wire('R09','F01',sent)
safe=(evidenceCard['entries'][0]['code']==evidenceStatus['code'] and evidenceStatus['revision']==1 and evidenceCard['waiting']==['VIDEO/52'] and evidenceSent==dict(calls=1,attempted=True) and not wire('K05','F01',gateFace)['ready'])
ok(safe,'통합 증거의 접수 상태와 대기 및 시도 수 확인')
mock=F01(one('F01',real=False,safe=safe))
audit=F02(one('F02',**wire('F01','F02',mock)))
firstCheck=wire('F01','F03',mock)
secondCheck=wire('F02','F03',audit)
ok(not F03(one('F03',**{**firstCheck,**secondCheck},sameBuild=firstCheck['build']==secondCheck['build']))['handoff'],'모의 통합으로는 제출 인계 금지')
social=wire('P04','D09',P04(dict(service=p,postId='17',rows=[post])))
ok(social['postId']=='17','위치를 진술과 대조')
# 가상 작성자 세션에서 새로 올린 영상으로 시작한다.
uploaded=P01(dict(allowed=True,synthetic=True,role='AUTHOR',site=v,rows=[],duration=40,attachment=dict(service=v,postId='51',version=1,fixture='clip51'),allowedFixtures=['clip51'],authorSession=dict(site=v,account='WRITER',alias='demo')))
channel=D06(one('D06',alias='demo'))
cmd=P03(wire('D06','P03',channel))
ok(cmd['args']==dict(alias='demo'),'플래너가 만든 채널 인자만으로 조회')
packet=R08(one('R08',**wire('D06','R08',channel),args=cmd['args'],grantRecord=wire('D05','R08',rightsTab)))
pub=P05(dict(**wire('P01','P05',uploaded),action=cmd['action'],**wire('R08','P05',packet)['args']))
ok(pub['posts']==[dict(service=v,postId='51',version=1,alias='demo',duration=40)],'새 영상 조회와 서버 전용 정보 제외')
newListing=D08(dict(**wire('P05','D08',pub),caseId=c,active=True,rows=[],issuedList=['A51']))
fresh=newListing['results'][0]
refs=[wire('D08','R05',r)['candidate'] for r in newListing['results']]
choice=R05(one('R05',toolCode=wire('P05','R05',pub)['code'],modelAnswer=dict(delegate='Planner',clue='URL',candidateRef='A51'),publicRefs=refs))
lookup=wire('R05','D06',choice)
follow=D06(one('D06',**lookup,candidates=newListing['results'],caseId=c))
ok(P03(wire('D06','P03',follow))['args']==dict(service=v,postId='51'),'후보 참조를 현재 사건에서만 실제 위치로 변환')
ok(D06(one('D06',**lookup,candidates=newListing['results'],caseId='C7'))==dict(state='REPLAN'),'다른 사건의 참조 차단')
publication=wire('P05','D09',pub)
raw=D02(dict(desk,person='U1',statement=dict(id='E3',targets=['VIDEO/51'],denied=True,private=True,revision=1)))
claimInput=dict(**wire('D02','D09',raw),**wire('D08','D09',fresh),site=publication['site'],publication=publication['posts'][0])
reason=D09(claimInput)
ok(D09(dict(claimInput,relation='AUTHORIZED'))==hold,'본인이 허용한 영상으로 확인된 경우 보류')
preview=P01(dict(rows=uploaded['rows'],allowed=True,synthetic=True,preview=publication['posts'][0]))
accepted=D10(dict(**wire('D08','D10',fresh),**wire('P01','D10',preview),type=reason['reasons'][0],**wire('D09','D10',reason)))
template=P06(dict(**wire('D10','P06',accepted),region=desk['region'],subject=desk['subject']))
q=wire('D10','D11',accepted)
row=dict(q,target=q['service']+'/'+q['postId'],answers=answers,**wire('P06','D11',template))
facts=D11(dict(targets=[row]))
ok(facts['targets'][0]['evidence']==['E3',1,1],'근거와 게시물 버전을 답변에 고정')
questionSpec=wire('P06','P07',template)
media=[r for r in wire('P05','P07',pub)['posts'] if all(r[k]==accepted[k] for k in ('service','postId','version'))]
def prepareAt(stamp):
    filled=wire('D11','P07',D11(dict(targets=[dict(row,answers=dict(answers,timeRange=stamp))])))['targets'][0]
    return P07(dict(**wire('D10','P07',accepted),answers=filled['answers'],duration=media[0]['duration'],fields=questionSpec['common']+questionSpec['local'],formId=questionSpec['formId'],verified=True,directOnly=False,issued='QV1'))
ok(prepareAt('00:12')==drafted and prepareAt('00:42')['state']=='INVALID','새 영상의 공개 길이로 시각 확인 후 네 필드만 준비')
profile=P01(dict(allowed=True,synthetic=True,role='AUTHOR',site=s,rows=[],bio='가온공방 본인입니다',attachment=dict(service=p,postId='17',version=1,fixture='profile17'),allowedFixtures=['profile17'],authorSession=dict(site=s,account='WRITER',alias='demo')))
identity=P04(dict(**wire('P01','P04',profile),service=p,postId='17'))
socialPub=wire('P04','D09',identity)
ok('author' not in identity and 'fixture' not in identity and socialPub['bio']=='가온공방 본인입니다','소개 문구만 공개하고 작성자 식별자와 시험 자료 이름은 제외')
victim=D02(dict(desk,person='U1',type='IMPERSONATION',types=['IMPERSONATION'],statement=dict(id='E4',targets=['PROFILE/17'],unauthorized=True,identity='가온공방',revision=1)))
profileHit=D08(dict(caseId=c,active=True,post=wire('P04','D08',identity),rows=[],issued='A17'))
proof=dict(**wire('D08','D09',profileHit),**wire('D02','D09',victim),site=s,publication=socialPub)
ok(D09(proof)==hold and D09(dict(proof,relation='OTHER'))['reasons']==['IMPERSONATION'],'사칭은 계정 관계를 확인한 뒤 판정')
emptyReport=D13(dict(investigation=[],entries=[]))
ok(D17(dict(public=True,**wire('D13','D17',emptyReport)))['display']==dict(counts={},items=[],receipts=[]),'0건이어도 결과 표시')
sessionInput=next(t['input'] for t in cases['D05'] if 'sessionScope' in t['input'])
g1=D05(sessionInput)
tick=next(t['input'] for t in cases['R11'] if t['scenario']=='동의한 세션에서 진행 확인')
polling=R11(dict(tick,newGrant=wire('D05','R11',g1)))
step=R08(one('R08',**wire('R11','R08',polling),grantRecord=wire('D05','R08',g1),sessionScope=tick['sessionScope'],sameTab=True,session=tick['session'],account=tick['account'],now=tick['now'],spent=[],restored=False))
ok(step['calls']==1 and step['sessionScope']['remaining']==1 and step['spent']==[g1['grant']],'동의 범위와 이번 조회권을 한 번씩 차감')
for now,allow in [(21,False),(35,True),(60,False)]:
    granted=D05(dict(sessionInput,grant='GS2',sessionScope=step['sessionScope'],now=now))
    ok(granted['active']==allow,'다음 시각과 만료 경계 '+str(now))


held=D09(dict(claimInput,claim=dict(claimInput['claim'],targets=['VIDEO/52'])))
item=dict(**wire('D08','D13',fresh),decision=wire('D09','D13',held))
report=D13(dict(caseId=c,entries=[],assessments=[item]))
shown=D17(dict(public=True,**wire('D13','D17',report)))['display']
ok(shown['counts']==dict(HELD=1) and not shown['receipts'],'진술 범위 밖의 영상은 보류로 표시')
partial=prepareAt(None)
waiting=dict(**wire('D08','D13',fresh),decision=wire('D09','D13',reason),form=wire('P07','D13',partial))
ok(D13(dict(caseId=c,entries=[],assessments=[waiting]))['report']['counts']==dict(WAITING=1),'시각 누락을 보완 대기로 보고')
server=P15(one('P15',trackRegistration=True))
snapshot=wire('P15','P10',server)
latest=next(t['input'] for t in cases['P10'] if 'currentRegistration' in t['input'])
activeState=P10(dict(latest,currentRegistration=snapshot['currentRegistration']))
ok(latest['record']['enabled'] and not activeState['enabled'] and 'owner' not in activeState,'해지 이후에도 접수 이력은 남고 서버의 소유자 정보는 공개하지 않음')
ok(P13(one('P13',**wire('P10','P13',activeState)))['state']=='STOP','이미 해지한 원등록에 대한 후속 알림 차단')


if visited!=set(edges):raise AssertionError(sorted(set(edges)-visited))
print('연결표를 사용한 경로',len(visited),'/',len(edges))
print('모의 연결·예외 검사 통과',len(log))
