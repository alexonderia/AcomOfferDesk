"""Explicit test fixtures for a local mail lab. Run only against development."""
import asyncio
from datetime import datetime, timedelta
import json
import sys

from app.core.config import settings
from app.core.uow import UnitOfWork
from app.infrastructure.iam_client import IamClient
from app.models.auth_models import UserAuthAccount
from app.models.orm_models import User, Profile, CompanyContact, Unit, UnitMember, Request
from app.services.files import FileService
from app.services.send_request_notification_email import SendRequestNotificationEmailUseCase


async def main():
    config = json.load(sys.stdin)
    assert settings.app_env == 'development' and settings.smtp_host == 'mail-test'
    assert settings.mail_receiver_enabled and not settings.email_enabled
    iam = IamClient()
    for actor in config['actors']:
        await iam.provision_direct_credentials(account_id=actor['account_id'], login=actor['login'],
            role=actor['role'], password=actor['password'])
    async with UnitOfWork() as uow:
        assert await uow.requests.get_by_id(request_id=config['request_id']) is None, 'Fixtures already exist'
        for actor in config['actors']:
            assert await uow.users.get_by_id(actor['login']) is None
            uow.session.add(User(id=actor['login'], id_role=actor['role_id'], status='active'))
        contractor = 'mail-lab-supplier'
        uow.session.add(User(id=contractor, id_role=3, status='active'))
        await uow.session.flush()
        unit = Unit(name='ТЕСТ ПОЧТЫ — изолированные данные стенда')
        uow.session.add(unit)
        await uow.session.flush()
        for actor in config['actors']:
            uow.session.add(UserAuthAccount(id_user=actor['login'], provider='iam', external_subject_id=actor['account_id'], is_active=True))
            uow.session.add(Profile(id=actor['login'], full_name=actor['name'], mail='responsible@lab.test'))
            uow.session.add(UnitMember(id_unit=unit.id, id_user=actor['login']))
        uow.session.add_all([Profile(id=contractor, full_name='Тестовый поставщик', mail='supplier@lab.test'),
            CompanyContact(id=contractor, company_name='ООО «Тестовый поставщик»', inn='7707083893',
                phone='+79990000000', mail='supplier@lab.test', note='Только тестовые данные почтового стенда'),
            UnitMember(id_unit=unit.id, id_user=contractor),
            Request(id=config['request_id'], id_user='mail-lab-owner', status='open',
                description='ТЕСТ ПОЧТЫ: поставка офисного оборудования', initial_amount=150000,
                deadline_at=datetime.utcnow()+timedelta(days=7))])
    async with UnitOfWork() as uow:
        use_case = SendRequestNotificationEmailUseCase(request_repository=uow.requests,
            profile_repository=uow.profiles, users=uow.users, email_service=__import__(
                'app.infrastructure.email.factory', fromlist=['build_queued_email_sender']).build_queued_email_sender(),
            file_service=FileService(uow.files))
        result = await use_case.execute(request_id=config['request_id'], contractor_role_id=3,
            additional_emails=['supplier@lab.test'], include_verified_contractors=False)
        assert result.expected_total == 1 and result.immediate_failure_count == 0
    print(json.dumps({'request_id':config['request_id'], 'queued_messages':1}, ensure_ascii=True))


asyncio.run(main())
