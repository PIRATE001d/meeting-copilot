import uuid
from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field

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


class WorkspaceOut(ORM):
    id: uuid.UUID
    name: str
    timezone: str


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
