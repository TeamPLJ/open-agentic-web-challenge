"""가상 입력에 대한 계약 시험용 예시입니다.
이 명세는 AI가 팀 회의록을 바탕으로 작성했습니다. 명세에 정한 입력과 출력의 형식과 의미, 변수명과 함수명은 그대로 유지합니다. 세부 구현 방식은 각 담당자가 필요에 따라 바꿀 수 있습니다."""
from copy import deepcopy
def solve(x):
    if x['action']=='get_post_public' and (not isinstance(x.get('postId'),str) or not x['postId'].isascii() or not x['postId'].isdigit()):return {'code':'UNSUPPORTED'}
    if x['site']=='SOCIAL' and x['action']=='lookup_profile' and x.get('alias'):return dict(action=x['action'],args={'alias':x['alias']})
    if x['site']=='SOCIAL' and x['action']=='get_post_public' and x['service'] in ['PROFILE','PHOTO']:return dict(action=x['action'],args=dict(service=x['service'],postId=x['postId']))
    return {'code':'UNSUPPORTED'}
