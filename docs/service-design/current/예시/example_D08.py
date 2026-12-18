"""가상 입력에 대한 계약 시험용 예시입니다.
이 명세는 AI가 팀 회의록을 바탕으로 작성했습니다. 명세에 정한 입력과 출력의 형식과 의미, 변수명과 함수명은 그대로 유지합니다. 세부 구현 방식은 각 담당자가 필요에 따라 바꿀 수 있습니다."""
from copy import deepcopy
def solve(x):
    def single(x):
        r=x.get('post') or {}
        hold={'state':'HOLD'}
        def text(v):return isinstance(v,str) and bool(v) and v==v.strip()
        def version(v):return type(v) is int and v>0
        if x.get('active') is not True or r.get('code')!='MATCH' or not text(x.get('caseId')):return hold
        if not text(r.get('postId')) or not r['postId'].isascii() or not r['postId'].isdigit() or not version(r.get('version')):return hold
        if (r.get('site'),r.get('service')) not in [('SOCIAL','PROFILE'),('SOCIAL','PHOTO'),('VIDEO','VIDEO')]:return hold
        key=[x['caseId'],r['site'],r['service'],r['postId']]
        hits=[c for c in x['rows'] if c.get('key')==key]
        if len(hits)>1:return hold
        old=hits[0] if hits else None
        candidate=old.get('candidate') if old else x.get('issued')
        if not text(candidate) or any(c is not old and c.get('candidate')==candidate for c in x['rows']):return hold
        if old and (not version(old.get('version')) or old['version']>r['version']):return hold
        return dict(key=key,candidate=candidate,version=r['version'],review=not old or old['version']!=r['version'])
    if 'posts' not in x:return single(x)
    if not isinstance(x['posts'],list) or not x['posts'] or x.get('code')!='MATCH' or not x.get('active'):return {'state':'HOLD'}
    rows=deepcopy(x['rows'])
    ids=list(x.get('issuedList',[]))
    output=[]
    for row in x['posts']:
        post=dict(row,site=x.get('site'),code=x['code']) if isinstance(row,dict) else {}
        value=single(dict(x,rows=rows,post=post,issued=ids[0] if ids else None))
        output.append(value)
        if 'key' not in value:continue
        prior=next((r for r in rows if r['key']==value['key']),None)
        if prior:prior['version']=value['version']
        else:
            ids.pop(0)
            rows.append({k:value[k] for k in ('key','candidate','version')})
    return dict(results=output,rows=rows)
