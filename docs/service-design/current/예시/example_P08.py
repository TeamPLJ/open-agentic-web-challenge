"""가상 입력에 대한 계약 시험용 예시입니다.
이 명세는 AI가 팀 회의록을 바탕으로 작성했습니다. 명세에 정한 입력과 출력의 형식과 의미, 변수명과 함수명은 그대로 유지합니다. 세부 구현 방식은 각 담당자가 필요에 따라 바꿀 수 있습니다."""
from copy import deepcopy
def solve(x):
    b=x['body']; prev=x['previous']
    if set(b)!={'postId','formId','category','requestId'} or not x['verified']:return {'code':'INVALID','stored':0}
    allowed={'SOCIAL':{'F1','F2','I1','I2'},'VIDEO':{'Y1'}}
    if b['formId'] not in allowed.get(x['site'],set()) or b['category'] not in (['IMPERSONATION'] if b['formId'] in ('F2','I2') else ['NCII','SYNTHETIC']):return {'code':'INVALID','stored':0}
    if not x.get('account') or 'pendingTargets' not in x or not b.get('requestId') or not b.get('postId'):return {'code':'INVALID','stored':0}
    if prev:
        if prev.get('owner')!=x['account'] or prev.get('site')!=x['site']:return dict(code='NOT_FOUND',stored=0)
        if prev['body']!=b:return {'code':'CONFLICT','stored':0}
        if prev.get('code')=='IN_PROGRESS':return {'code':'IN_PROGRESS','stored':0}
        if prev['reply'].get('site')!=x['site'] or prev['reply'].get('requestId')!=b['requestId']:return dict(code='CONFLICT',stored=0)
        return {'reply':prev['reply'],'stored':0}
    service={'F1':'PROFILE','F2':'PROFILE','I1':'PHOTO','I2':'PHOTO','Y1':'VIDEO'}[b['formId']]
    if not isinstance(b['postId'],str) or not b['postId'].isascii() or not b['postId'].isdigit() or not isinstance(b['requestId'],str) or not b['requestId'].strip():return dict(code='INVALID',stored=0)
    if sum(r.get('service')==service and r.get('postId')==b['postId'] for r in x.get('rows',[]))!=1:return dict(code='NOT_FOUND',stored=0)
    key=dict(site=x['site'],account=x['account'],service=service,postId=b['postId'])
    if any(all(row.get(k)==val for k,val in key.items()) for row in x['pendingTargets']):return dict(code='IN_PROGRESS',stored=0)
    return {'reply':dict(site=x['site'],requestId=b['requestId'],receiptId=x['receipt'],code='PENDING',revision=1),'stored':1}
