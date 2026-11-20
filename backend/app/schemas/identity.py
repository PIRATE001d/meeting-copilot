import uuid
from typing import Literal

import email_validator
from pydantic import BaseModel, ConfigDict, EmailStr, Field

# Self-hosted teams often use internal domains (.local, .test, .internal); don't reject them.
email_validator.SPECIAL_USE_DOMAIN_NAMES = []

Role = Literal["owner", "admin", "member", "viewer"]


class ORM(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class RegisterIn(BaseModel):
    email: EmailStr
    name: str = Field(min_length=1, max_length=200)
    password: str = Field(min_length=8, max_length=200)


class LoginIn(BaseModel):
    email: EmailStr
    password: str


class UserOut(ORM):
    id: uuid.UUID
    email: str
    name: str


class AuthOut(BaseModel):
    user: UserOut
    access_token: str  # also set as httpOnly cookie; returned for non-browser clients (extension)


class WorkspaceIn(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    timezone: str = "UTC"
    bot_name: str | None = Field(default=None, max_length=60)
    calendar_auto_join: bool | None = None  # None leaves it as it is


class WorkspaceOut(ORM):
    id: uuid.UUID
    name: str
    timezone: str
    bot_name: str | None = None
    calendar_auto_join: bool = False


class WorkspaceWithRole(WorkspaceOut):
    role: Role
    member_id: uuid.UUID


class MemberIn(BaseModel):
    display_name: str = Field(min_length=1, max_length=200)
    email: EmailStr | None = None
    role: Role = "member"
    aliases: list[str] = []


class MemberPatch(BaseModel):
    display_name: str | None = Field(default=None, min_length=1, max_length=200)
    email: EmailStr | None = None
    role: Role | None = None
    aliases: list[str] | None = None


class MemberOut(ORM):
    id: uuid.UUID
    user_id: uuid.UUID | None
    display_name: str
    email: str | None
    role: Role
    aliases: list[str]


class ProjectIn(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    description: str = ""


class ProjectPatch(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    description: str | None = None


class ProjectOut(ORM):
    id: uuid.UUID
    name: str
    description: str
