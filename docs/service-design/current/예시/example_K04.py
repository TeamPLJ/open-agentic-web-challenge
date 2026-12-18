"""가상 입력에 대한 계약 시험용 예시입니다.
이 명세는 AI가 팀 회의록을 바탕으로 작성했습니다. 명세에 정한 입력과 출력의 형식과 의미, 변수명과 함수명은 그대로 유지합니다. 세부 구현 방식은 각 담당자가 필요에 따라 바꿀 수 있습니다."""
from copy import deepcopy
def solve(x):
    import re
    hold={'code':'HOLD'}
    if x.get('module')!='FACE' or not x.get('ready') or not x.get('modelVersion') or x['modelVersion']!=x.get('installed') or not x.get('bound'):return hold
    if x.get('service') not in {'SOCIAL':['PROFILE','PHOTO'],'VIDEO':['VIDEO']}.get(x.get('site'),[]):return hold
    if type(x.get('version')) is not int or x['version']<1 or not re.fullmatch('[0-9]+',str(x.get('postId',''))):return hold
    result=x.get('comparison',{})
    v=result.get('verdict')
    if result.get('error') or v=='error':return {'code':'ERROR'}
    if v in ('no_match','no_face'):return {'code':v.upper()}
    if v!='candidate':return hold
    d=result.get('pdq_distance')
    if d is not None and (type(d) is not int or not 0<=d<=256):return hold
    if d is not None and d<=30:signal='PHOTO_SIMILAR'
    elif result.get('face_count')==1 and len(result.get('faces',[]))==1 and result['faces'][0].get('verdict')=='candidate':signal='FACE_SIMILAR'
    else:return hold
    return dict(code='MATCH',signal=signal,**{k:x[k] for k in ['site','service','postId','version']})
