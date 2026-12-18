"""가상 입력에 대한 계약 시험용 예시입니다.
이 명세는 AI가 팀 회의록을 바탕으로 작성했습니다. 명세에 정한 입력과 출력의 형식과 의미, 변수명과 함수명은 그대로 유지합니다. 세부 구현 방식은 각 담당자가 필요에 따라 바꿀 수 있습니다."""
from copy import deepcopy
def solve(x):
    a=x['approval']; b=x['body']; ctx=x['current']
    stop={'state':'STOP','calls':0}
    g=x.get('grantRecord') or {}
    if x.get('restored') is not False or x.get('active') is not True or g.get('active') is not True:return stop
    if not all(isinstance(ctx.get(k),str) and ctx[k].strip()==ctx[k] and ctx[k] for k in ('grant','session','account','site','origin','caseId','target','purpose')):return stop
    if g.get('grant')!=ctx['grant'] or g.get('caseId')!=ctx['caseId'] or ctx['site'] not in g.get('sites',[]):return stop
    if ctx['purpose'] not in g.get('purposes',[]) or 'STATUS' in g['purposes'] or g.get('requestIds')!=[]:return stop
    if ctx['origin']!={'VIDEO':'video.example','SOCIAL':'social.example'}.get(ctx['site']):return stop
    if ctx['purpose']=='HASH' and ctx['site']!='SOCIAL':return stop
    if ctx['purpose']=='REPORT':
        if type(ctx.get('version')) is not int or ctx['version']<1 or x.get('postVersion')!=ctx['version'] or type(x.get('postVersion')) is not int:return stop
        if ctx.get('reason')!=b.get('category') or not str(b.get('postId','')).isascii():return stop
    if not isinstance(b.get('requestId'),str) or not b['requestId'].strip():return stop
    action=ctx.get('action')
    if action not in ('report','submit_hash','protect','cancel') or ctx.get('site') not in ('SOCIAL','VIDEO') or ctx.get('purpose')!={'report':'REPORT','submit_hash':'HASH','protect':'PROTECT','cancel':'CANCEL'}.get(action):return stop
    if action=='report':
        service={'F1':'PROFILE','F2':'PROFILE','I1':'PHOTO','I2':'PHOTO','Y1':'VIDEO'}.get(b.get('formId'))
        if set(b)!={'postId','formId','category','requestId'} or not service or not isinstance(b['postId'],str) or not b['postId'].isdigit():return stop
        if ctx.get('target')!=service+'/'+b['postId'] or ctx['site']!=('VIDEO' if service=='VIDEO' else 'SOCIAL'):return stop
        if b['category'] not in (['IMPERSONATION'] if b['formId'] in ('F2','I2') else ['NCII','SYNTHETIC']):return stop
        if type(ctx.get('answerVersion')) is not int or ctx['answerVersion']<1:return stop
    elif set(b)!={'kind','ref','requestId'} or not b.get('ref') or b.get('ref')!=ctx.get('target') or b.get('kind')!=ctx.get('purpose'):return stop
    if not a.get('once') or not x['active'] or x['attempted'] or x['remaining']<1 or a['binding']!=ctx or a['body']!=b:return stop
    scope={k:ctx[k] for k in ('caseId','account','site','purpose','target')}
    if not isinstance(x.get('unresolved'),list):return stop
    for pending in x['unresolved']:
        if not isinstance(pending,dict) or not all(pending.get(k) for k in (*scope,'requestId')):return stop
        if pending['requestId']==b['requestId'] or all(pending[k]==v for k,v in scope.items()):return stop
    return dict(args=b,site=ctx['site'],requestId=b['requestId'],attempted=True,remaining=x['remaining']-1,calls=1,attempt=dict(scope,requestId=b['requestId']))
