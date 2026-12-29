# -*- coding: utf-8 -*-
"""
IOSTAR-PM Workgroup — 다중 사용자 DB 웹 서버 (인증 + 충돌 감지)
================================================================================
1) 인증(Authentication)
   - /api/auth/login 으로 멤버 ID + 암호(SHA-256 해시) 검증 후 세션 토큰 발급
   - 모든 데이터·채팅 API 는 "Authorization: Bearer <token>" 필수 (미인증 401)
   - 신규 사용자 자가 등록(/api/auth/register) → 기본 권한 VIEWER(조회), 담당은 하나만(전체 불가)
2) 권한(Authorization) - 브라우저(js/data-store.js Permission)와 동일 규칙을 서버에서 재검증
   - SYS_ADMIN / PM : 전체 데이터 저장
   - LEAD(총괄리더)  : 전체 서브시스템 업무 데이터 저장 (기준정보 제외)
   - MEMBER         : 담당 서브시스템 데이터만 저장 (그 외 변경은 거부 → blocked 응답)
3) 동시 저장 충돌 감지
   - 데이터셋을 파티션(서브시스템 / 행 ID / 전체) 단위 리비전으로 관리
   - 클라이언트가 불러온 이후 다른 사용자가 같은 파티션을 저장했으면 409 + 충돌 목록 반환
   - force=true(덮어쓰기) 일 때만 강제 저장
4) 데이터 무손실 저장: 데이터셋 원본 JSON(TB_WBS_DATASET) 기준 저장/조회
   - 외부 조회용 관계형 테이블(TB_WBS_TASK 등)은 저장 시 자동 미러링
   - 빈 DB는 data/initial_data.json 으로 초기화
5) 보안: 경로 탐색 차단, 서버/DB 파일 직접 다운로드 차단, 보안 헤더, 요청 크기 제한
"""
