from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime
from typing import Optional

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    Date,
    ForeignKey,
    ForeignKeyConstraint,
    Integer,
    LargeBinary,
    JSON,
    Numeric,
    SmallInteger,
    Text,
    TIMESTAMP,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column, query_expression, relationship
from sqlalchemy.dialects.postgresql import JSONB


from app.models.base import Base


class Role(Base):
    __tablename__ = "roles"

    id: Mapped[int] = mapped_column(SmallInteger, primary_key=True)
    role: Mapped[str] = mapped_column(Text, unique=True, nullable=False)


@dataclass(slots=True)
class TgUser:
    id: int
    status: str


@dataclass(slots=True)
class MaxUser:
    id: str
    status: str


class User(Base):
    __tablename__ = "users"
    __table_args__ = (
        CheckConstraint(
            "status IN ('active','inactive','review','blacklist')",
            name="users_status_check",
        ),
    )

    id: Mapped[str] = mapped_column(Text, primary_key=True)
    id_role: Mapped[int] = mapped_column(SmallInteger, ForeignKey("roles.id"), nullable=False)
    id_parent: Mapped[Optional[str]] = mapped_column(
        Text,
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    status: Mapped[str] = mapped_column(Text, nullable=False, server_default="review")
    created_at: Mapped[str] = mapped_column(TIMESTAMP, nullable=False, server_default=func.now())
    updated_at: Mapped[str] = mapped_column(TIMESTAMP, nullable=False, server_default=func.now())
    tg_user_id: Mapped[Optional[int]] = query_expression()
    profile: Mapped[Optional[Profile]] = relationship(
        "Profile",
        back_populates="user",
        cascade="all, delete-orphan",
        uselist=False,
    )
    company_contact: Mapped[Optional[CompanyContact]] = relationship(
        "CompanyContact",
        back_populates="user",
        cascade="all, delete-orphan",
        uselist=False,
    )


class Profile(Base):
    __tablename__ = "profiles"

    id: Mapped[str] = mapped_column(Text, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    full_name: Mapped[str] = mapped_column(Text, nullable=False)
    phone: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    mail: Mapped[Optional[str]] = mapped_column(Text, nullable=True)

    user: Mapped[User] = relationship("User", back_populates="profile")


class CompanyContact(Base):
    __tablename__ = "company_contacts"

    id: Mapped[str] = mapped_column(Text, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    company_name: Mapped[str] = mapped_column(Text, nullable=False)
    inn: Mapped[str] = mapped_column(Text, nullable=False)
    phone: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    mail: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    address: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    note: Mapped[Optional[str]] = mapped_column(Text, nullable=True)

    user: Mapped[User] = relationship("User", back_populates="company_contact")


class Unit(Base):
    __tablename__ = "units"
    __table_args__ = (
        UniqueConstraint("id_parent", "name", name="units_parent_name_key"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(Text, nullable=False)
    id_parent: Mapped[int | None] = mapped_column(
        BigInteger,
        ForeignKey("units.id", ondelete="RESTRICT"),
        nullable=True,
    )
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="true")
    id_created_by_user: Mapped[str | None] = mapped_column(
        Text,
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    created_at: Mapped[str] = mapped_column(TIMESTAMP, nullable=False, server_default=func.now())
    updated_at: Mapped[str] = mapped_column(TIMESTAMP, nullable=False, server_default=func.now())

    parent: Mapped[Optional["Unit"]] = relationship(
        "Unit",
        remote_side="Unit.id",
        back_populates="children",
    )
    children: Mapped[list["Unit"]] = relationship(
        "Unit",
        back_populates="parent",
    )
    members: Mapped[list["UnitMember"]] = relationship(
        "UnitMember",
        back_populates="unit",
        cascade="all, delete-orphan",
    )


class UnitMember(Base):
    __tablename__ = "unit_members"

    id_unit: Mapped[int] = mapped_column(
        BigInteger,
        ForeignKey("units.id", ondelete="CASCADE"),
        primary_key=True,
    )
    id_user: Mapped[str] = mapped_column(
        Text,
        ForeignKey("users.id", ondelete="CASCADE"),
        primary_key=True,
    )
    id_assigned_by_user: Mapped[str | None] = mapped_column(
        Text,
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="true")
    created_at: Mapped[str] = mapped_column(TIMESTAMP, nullable=False, server_default=func.now())
    updated_at: Mapped[str] = mapped_column(TIMESTAMP, nullable=False, server_default=func.now())

    unit: Mapped[Unit] = relationship("Unit", back_populates="members")


class StorageObject(Base):
    __tablename__ = "storage_objects"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    storage_bucket: Mapped[str] = mapped_column(Text, nullable=False)
    storage_key: Mapped[str] = mapped_column(Text, nullable=False, unique=True)
    content_sha256: Mapped[str] = mapped_column(Text, nullable=False)
    mime_type: Mapped[str] = mapped_column(Text, nullable=False)
    size_bytes: Mapped[int] = mapped_column(BigInteger, nullable=False)

    files: Mapped[list["File"]] = relationship("File", back_populates="storage_object")


class File(Base):
    __tablename__ = "files"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    id_storage_object: Mapped[int] = mapped_column(
        BigInteger,
        ForeignKey("storage_objects.id", ondelete="RESTRICT"),
        nullable=False,
    )
    original_name: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[str] = mapped_column(TIMESTAMP, nullable=False, server_default=func.now())

    storage_object: Mapped[StorageObject] = relationship("StorageObject", back_populates="files", lazy="joined")

    @property
    def path(self) -> str:
        return self.storage_object.storage_key

    @property
    def name(self) -> str:
        return self.original_name

    @property
    def storage_bucket(self) -> str:
        return self.storage_object.storage_bucket

    @property
    def storage_key(self) -> str:
        return self.storage_object.storage_key

    @property
    def content_sha256(self) -> str:
        return self.storage_object.content_sha256

    @property
    def mime_type(self) -> str:
        return self.storage_object.mime_type

    @property
    def size_bytes(self) -> int:
        return self.storage_object.size_bytes


class Request(Base):
    __tablename__ = "requests"
    __table_args__ = (
        CheckConstraint(
            "status IN ('open','review','closed','cancelled')",
            name="requests_status_check",
        ),
    )

    id: Mapped[str] = mapped_column(Text, primary_key=True)
    description: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(Text, nullable=False, server_default="open")
    deadline_at: Mapped[str] = mapped_column(TIMESTAMP, nullable=False)
    created_at: Mapped[str] = mapped_column(TIMESTAMP, nullable=False, server_default=func.now())
    closed_at: Mapped[Optional[str]] = mapped_column(TIMESTAMP, nullable=True)
    
    id_offer: Mapped[Optional[int]] = mapped_column(
        BigInteger,
        ForeignKey("offers.id", ondelete="SET NULL"),
        nullable=True,
    )
    id_plan: Mapped[Optional[int]] = mapped_column(
        BigInteger,
        ForeignKey("economy_plans.id", ondelete="SET NULL"),
        nullable=True,
    )

    id_user: Mapped[str] = mapped_column(Text, ForeignKey("users.id"), nullable=False)
    initial_amount: Mapped[float | None] = mapped_column(Numeric(14, 2), nullable=True)
    final_amount: Mapped[float | None] = mapped_column(Numeric(14, 2), nullable=True)
    updated_at: Mapped[str] = mapped_column(TIMESTAMP, nullable=False, server_default=func.now())

    offers: Mapped[list["Offer"]] = relationship(
        "Offer",
        back_populates="request",
        foreign_keys="Offer.id_request",
        cascade="all, delete-orphan",
    )

    chosen_offer: Mapped[Optional["Offer"]] = relationship(
        "Offer",
        foreign_keys=[id_offer],
        post_update=True,
    )
    hidden_contractors: Mapped[list["RequestHiddenContractor"]] = relationship(
        "RequestHiddenContractor",
        back_populates="request",
        cascade="all, delete-orphan",
    )


class RequestHiddenContractor(Base):
    __tablename__ = "request_hidden_contractors"

    request_id: Mapped[str] = mapped_column(
        "id_request",
        Text,
        ForeignKey("requests.id", ondelete="CASCADE"),
        primary_key=True,
    )
    contractor_user_id: Mapped[str] = mapped_column(
        "id_user",
        Text,
        ForeignKey("users.id"),
        primary_key=True,
    )

    request: Mapped["Request"] = relationship("Request", back_populates="hidden_contractors")


class Offer(Base):
    __tablename__ = "offers"
    __table_args__ = (
        UniqueConstraint("id", "id_request", name="offers_id_request_unique"),
        CheckConstraint(
            "status IN ('submitted','deleted','accepted','rejected')",
            name="offers_status_check",
        ),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    id_request: Mapped[str] = mapped_column(
        Text,
        ForeignKey("requests.id", ondelete="CASCADE"),
    )
    id_user: Mapped[str | None] = mapped_column(Text, ForeignKey("users.id"), nullable=True)
    status: Mapped[str] = mapped_column(Text, nullable=False, server_default="submitted")
    offer_amount: Mapped[float | None] = mapped_column(Numeric(14, 2), nullable=True)
    created_at: Mapped[str] = mapped_column(TIMESTAMP, nullable=False, server_default=func.now())
    updated_at: Mapped[str] = mapped_column(TIMESTAMP, nullable=False, server_default=func.now())

    request: Mapped["Request"] = relationship(
        "Request",
        back_populates="offers",
        foreign_keys=[id_request],
    )


class RequestOfferStats(Base):
    __tablename__ = "request_offer_stats"

    request_id: Mapped[str] = mapped_column(
        Text,
        ForeignKey("requests.id", ondelete="CASCADE"),
        primary_key=True,
    )
    count_submitted: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")
    count_deleted_alert: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")
    count_accepted_total: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")
    count_rejected_total: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")
    updated_at: Mapped[str] = mapped_column(TIMESTAMP, nullable=False, server_default=func.now())


class UserNotification(Base):
    __tablename__ = "user_notifications"
    __table_args__ = (
        CheckConstraint(
            "type IN ("
            "'offer.created',"
            "'offer.updated',"
            "'offer.status_changed',"
            "'email.sent',"
            "'email.failed',"
            "'request.created',"
            "'request.files_changed',"
            "'request.responsible_changed',"
            "'request.deadline_changed',"
            "'request.status_changed',"
            "'user.status_changed',"
            "'user.review_required',"
            "'plan.assigned',"
            "'plan.updated',"
            "'system.warning'"
            ")",
            name="user_notifications_type_chk",
        ),
        CheckConstraint(
            "severity IN ('info','success','warning','error')",
            name="user_notifications_severity_chk",
        ),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    user_id: Mapped[str] = mapped_column(Text, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    type: Mapped[str] = mapped_column(Text, nullable=False)
    severity: Mapped[str] = mapped_column(Text, nullable=False)
    title: Mapped[str] = mapped_column(Text, nullable=False)
    body: Mapped[str] = mapped_column(Text, nullable=False)
    entity_type: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    entity_id: Mapped[Optional[int]] = mapped_column(BigInteger, nullable=True)
    link_url: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    payload: Mapped[Optional[dict]] = mapped_column(JSON, nullable=True)
    read_at: Mapped[Optional[str]] = mapped_column(TIMESTAMP, nullable=True)
    created_at: Mapped[str] = mapped_column(TIMESTAMP, nullable=False, server_default=func.now())


class RequestFile(Base):
    __tablename__ = "request_files"

    id: Mapped[int] = mapped_column(BigInteger, ForeignKey("files.id", ondelete="RESTRICT"), primary_key=True)
    id_request: Mapped[str] = mapped_column(Text, ForeignKey("requests.id", ondelete="CASCADE"))


class RequestHiddenFile(Base):
    __tablename__ = "request_hidden_files"

    id: Mapped[int] = mapped_column(BigInteger, ForeignKey("files.id", ondelete="RESTRICT"), primary_key=True)
    id_request: Mapped[str] = mapped_column(Text, ForeignKey("requests.id", ondelete="CASCADE"), nullable=False)
    is_specification_source: Mapped[Optional[bool]] = mapped_column(Boolean, nullable=True, server_default="false")


class OfferFile(Base):
    __tablename__ = "offer_files"

    id: Mapped[int] = mapped_column(BigInteger, ForeignKey("files.id", ondelete="RESTRICT"), primary_key=True)
    id_offer: Mapped[int] = mapped_column(BigInteger, ForeignKey("offers.id", ondelete="CASCADE"))


class NormativeFile(Base):
    __tablename__ = "normative_files"
    __table_args__ = (
        CheckConstraint(
            "document_status IN ('actual', 'outdated')",
            name="normative_files_document_status_chk",
        ),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    id_file: Mapped[int] = mapped_column(BigInteger, ForeignKey("files.id", ondelete="RESTRICT"), nullable=False)
    unit_id: Mapped[Optional[int]] = mapped_column(BigInteger, ForeignKey("units.id", ondelete="RESTRICT"), nullable=True)
    status: Mapped[str] = mapped_column("document_status", Text, nullable=False, server_default="actual")


class FeedBack(Base):
    __tablename__ = "feed_back"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    text: Mapped[str] = mapped_column(Text, nullable=False)
    author_name_snapshot: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    author_user_id: Mapped[Optional[str]] = mapped_column(Text, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at: Mapped[Optional[datetime]] = mapped_column(TIMESTAMP(timezone=True), nullable=True)
    author_name: Mapped[Optional[str]] = query_expression()


class FeedbackFile(Base):
    __tablename__ = "feedback_files"

    id: Mapped[int] = mapped_column(BigInteger, ForeignKey("files.id", ondelete="RESTRICT"), primary_key=True)
    feedback_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("feed_back.id", ondelete="CASCADE"), nullable=False, index=True)


class UserStatusPeriod(Base):
    __tablename__ = "user_status_periods"
    __table_args__ = (
        CheckConstraint(
            "status IN ('sick', 'vacation', 'fired', 'maternity', 'business_trip', 'unavailable')",
            name="user_status_periods_status_check",
        ),
        CheckConstraint("ended_at >= started_at", name="user_status_periods_period_chk"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    id_user: Mapped[str] = mapped_column(Text, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    status: Mapped[str] = mapped_column(Text, nullable=False)
    started_at: Mapped[str] = mapped_column(TIMESTAMP, nullable=False, server_default=func.now())
    ended_at: Mapped[str] = mapped_column(TIMESTAMP, nullable=False)


class EconomyPlan(Base):
    __tablename__ = "economy_plans"
    __table_args__ = (
        CheckConstraint("period_end >= period_start", name="economy_plans_period_chk"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    id_parent_plan: Mapped[int | None] = mapped_column(
        BigInteger,
        ForeignKey("economy_plans.id", ondelete="RESTRICT"),
        nullable=True,
    )
    name: Mapped[str] = mapped_column(Text, nullable=False)
    id_user: Mapped[str] = mapped_column(Text, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    id_parent_user_snapshot: Mapped[str | None] = mapped_column(
        Text,
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    period_start: Mapped[date] = mapped_column(Date, nullable=False)
    period_end: Mapped[date] = mapped_column(Date, nullable=False)
    plan_amount: Mapped[float] = mapped_column(Numeric(14, 2), nullable=False)
    fact_amount: Mapped[float | None] = mapped_column(Numeric(14, 2), nullable=True)
    created_at: Mapped[str] = mapped_column(TIMESTAMP, nullable=False, server_default=func.now())
    updated_at: Mapped[str] = mapped_column(TIMESTAMP, nullable=False, server_default=func.now())


class InboundOfferEmail(Base):
    __tablename__ = "inbound_offer_emails"
    __table_args__ = (
        UniqueConstraint("mailbox_key", "folder", "uidvalidity", "imap_uid", name="inbound_email_delivery_unique"),
        ForeignKeyConstraint(["offer_id", "request_id"], ["offers.id", "offers.id_request"],
                             name="inbound_email_request_offer_fk", ondelete="RESTRICT"),
        CheckConstraint("(routing_status='assigned' AND offer_id IS NOT NULL AND request_id IS NOT NULL) "
                        "OR (routing_status IN ('unassigned','spam') AND offer_id IS NULL)", name="inbound_email_routing_check"),
        CheckConstraint("processing_status IN ('pending','processing','processed','retry','failed')", name="inbound_email_processing_check"),
        CheckConstraint("attempts >= 0", name="inbound_email_attempts_check"),
        CheckConstraint("(mailbox_key IS NULL AND folder IS NULL AND uidvalidity IS NULL AND imap_uid IS NULL) "
                        "OR (mailbox_key IS NOT NULL AND btrim(mailbox_key) <> '' AND folder IS NOT NULL "
                        "AND btrim(folder) <> '' AND uidvalidity IS NOT NULL AND uidvalidity > 0 "
                        "AND imap_uid IS NOT NULL AND imap_uid > 0)", name="inbound_email_imap_check"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    message_id: Mapped[str | None] = mapped_column(Text, nullable=True)
    offer_id: Mapped[int | None] = mapped_column(BigInteger, ForeignKey("offers.id", ondelete="RESTRICT"), nullable=True)
    request_id: Mapped[str | None] = mapped_column(Text, ForeignKey("requests.id", ondelete="RESTRICT"), nullable=True)
    sender_email: Mapped[str] = mapped_column(Text, nullable=False)
    body: Mapped[str] = mapped_column(Text, nullable=False)
    received_at: Mapped[datetime] = mapped_column(TIMESTAMP, nullable=False, server_default=func.now())
    mailbox_key: Mapped[str | None] = mapped_column(Text)
    folder: Mapped[str | None] = mapped_column(Text)
    uidvalidity: Mapped[int | None] = mapped_column(BigInteger)
    imap_uid: Mapped[int | None] = mapped_column(BigInteger)
    content_sha256: Mapped[str | None] = mapped_column(Text)
    subject: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    routing_status: Mapped[str] = mapped_column(Text, nullable=False, server_default="unassigned")
    routing_reason: Mapped[str | None] = mapped_column(Text)
    processing_status: Mapped[str] = mapped_column(Text, nullable=False, server_default="pending")
    assignment_method: Mapped[str | None] = mapped_column(Text)
    assigned_by: Mapped[str | None] = mapped_column(Text, ForeignKey("users.id", ondelete="RESTRICT"))
    assigned_at: Mapped[datetime | None] = mapped_column(TIMESTAMP(timezone=True))
    imported_at: Mapped[datetime] = mapped_column(TIMESTAMP(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(TIMESTAMP(timezone=True), server_default=func.now())
    processed_at: Mapped[datetime | None] = mapped_column(TIMESTAMP(timezone=True))
    attempts: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")
    next_attempt_at: Mapped[datetime | None] = mapped_column(TIMESTAMP(timezone=True))
    last_error_code: Mapped[str | None] = mapped_column(Text)


class InboundEmailContent(Base):
    __tablename__ = "inbound_email_content"

    email_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("inbound_offer_emails.id", ondelete="CASCADE"), primary_key=True)
    raw_mime: Mapped[bytes | None] = mapped_column(LargeBinary)
    headers: Mapped[dict] = mapped_column(JSONB, nullable=False, server_default="{}")
    body_text: Mapped[str | None] = mapped_column(Text)
    body_html: Mapped[str | None] = mapped_column(Text)


class InboundEmailFile(Base):
    __tablename__ = "inbound_email_files"

    email_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("inbound_offer_emails.id", ondelete="CASCADE"), primary_key=True)
    file_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("files.id", ondelete="RESTRICT"), primary_key=True)


class InboundEmailReviewRecipient(Base):
    __tablename__ = "inbound_email_review_recipients"
    __table_args__ = (
        CheckConstraint("decision IN ('pending','spam')"),
        CheckConstraint("(decision='pending' AND decided_at IS NULL) OR (decision='spam' AND decided_at IS NOT NULL)",
                        name="inbound_email_decision_time_check"),
    )

    email_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("inbound_offer_emails.id", ondelete="CASCADE"), primary_key=True)
    reviewer_user_id: Mapped[str] = mapped_column(Text, ForeignKey("users.id", ondelete="RESTRICT"), primary_key=True)
    reviewer_scope_snapshot: Mapped[dict] = mapped_column(JSONB, nullable=False, server_default="{}")
    decision: Mapped[str] = mapped_column(Text, nullable=False, server_default="pending")
    created_at: Mapped[datetime] = mapped_column(TIMESTAMP(timezone=True), server_default=func.now())
    decided_at: Mapped[datetime | None] = mapped_column(TIMESTAMP(timezone=True))


class MailboxSyncState(Base):
    __tablename__ = "mailbox_sync_state"
    __table_args__ = (
        CheckConstraint("btrim(mailbox_key) <> ''"),
        CheckConstraint("btrim(folder) <> ''"),
        CheckConstraint("uidvalidity > 0"),
        CheckConstraint("last_registered_uid >= 0"),
    )

    mailbox_key: Mapped[str] = mapped_column(Text, primary_key=True)
    folder: Mapped[str] = mapped_column(Text, primary_key=True)
    uidvalidity: Mapped[int] = mapped_column(BigInteger, nullable=False)
    last_registered_uid: Mapped[int] = mapped_column(BigInteger, nullable=False, server_default="0")
    last_success_at: Mapped[datetime | None] = mapped_column(TIMESTAMP(timezone=True))
    lease_owner: Mapped[str | None] = mapped_column(Text)
    lease_until: Mapped[datetime | None] = mapped_column(TIMESTAMP(timezone=True))
