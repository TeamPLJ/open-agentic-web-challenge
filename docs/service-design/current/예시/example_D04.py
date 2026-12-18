"""가상 입력에 대한 계약 시험용 예시입니다."""
from copy import deepcopy
def solve(x):
    import re
    m=re.fullmatch(r'https://(social|video)\.example/(PROFILE|PHOTO|VIDEO)/([0-9]+)(?:[?#].*)?',x['url'])
    if not m or (m[1]=='video')!=(m[2]=='VIDEO'):return {'state':'INVALID'}
    return dict(clue='URL',site=m[1].upper(),service=m[2],postId=m[3])
