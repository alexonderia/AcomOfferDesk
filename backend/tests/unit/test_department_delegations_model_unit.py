from app.domain.department_delegations import (
    DEPARTMENT_DELEGATIONS,
    DEPARTMENT_PERMISSION_TO_DELEGATION_ROLE,
)


def test_department_delegations_exclude_retired_chats_and_files_group():
    assert all("chats" not in code and "files" not in code for code in DEPARTMENT_PERMISSION_TO_DELEGATION_ROLE)
    assert all(item.group != "chats" for item in DEPARTMENT_DELEGATIONS)
