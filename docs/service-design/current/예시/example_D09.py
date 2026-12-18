"""가상 입력에 대한 계약 시험용 예시입니다.
이 명세는 AI가 팀 회의록을 바탕으로 작성했습니다. 명세에 정한 입력과 출력의 형식과 의미, 변수명과 함수명은 그대로 유지합니다. 세부 구현 방식은 각 담당자가 필요에 따라 바꿀 수 있습니다."""
from copy import deepcopy
def solve(x):
    if 'claim' in x:
        deny={'state':'HOLD'}
        r=x['claim']
        post=x.get('publication',{})
        key=x.get('key',[])
        if len(key)!=4 or x.get('caseId')!=key[0] or not x.get('person') or not r.get('id') or not r.get('revision'):return deny
        if [post.get(k) for k in ('service','postId','version')]!=[*key[2:],x.get('version')] or x.get('site')!=key[1]:return deny
        target=key[2]+'/'+key[3]
        if target not in r.get('targets',[]) or target in r.get('exceptions',[]) or x.get('conflict') or x.get('relation')=='AUTHORIZED':return deny
        reasons=[]
        if r.get('denied') is True and r.get('private') is True:reasons.append('NCII')
        if r.get('change','').strip() not in ('','모름','미확인'):reasons.append('SYNTHETIC')
        # 모의 소개 문구는 인용문과 팬 계정을 구분할 수 있는 좁은 규칙만 사용한다.
        if r.get('unauthorized') is True and r.get('identity') and post.get('bio')==r['identity']+' 본인입니다' and x.get('relation')=='OTHER':
            reasons.append('IMPERSONATION')
        if not reasons or x.get('relation')=='COMPROMISED':return deny
        return dict(qualified=True,basisFor=x['candidate'],basisVersion=x['version'],reasons=reasons,
                    person=x['person'],facts=r['id'],evidenceVersion=r['revision'])

    if x['candidate']!=x['basisFor'] or x['version']!=x['basisVersion']:return {'state':'HOLD'}
    rules={'FALSE_ACCOUNT':'IMPERSONATION','FALSE_BIO':'IMPERSONATION','NO_CONSENT':'NCII','CHANGE_DESCRIPTION':'SYNTHETIC'}
    reasons=list(dict.fromkeys(rules[b] for b in x['facts'] if b in rules))
    if 'types' in x:reasons=[t for t in reasons if t in x['types']]
    return dict(candidate=x['candidate'],version=x['version'],reasons=reasons) if reasons else {'state':'HOLD'}
