from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, HTTPException, Request, Response, status
from sqlalchemy import func, select, update

from app.core.config import get_settings
from app.core.deps import ACCESS_COOKIE, REFRESH_COOKIE, CurrentUser, SessionDep
from app.core.security import (
    create_access_token,
    hash_password,
    hash_refresh_token,
    new_refresh_token,
    verify_password,
)
from app.models import RefreshToken, User, WorkspaceMember
from app.schemas.identity import AuthOut, LoginIn, RegisterIn, UserOut

router = APIRouter(prefix="/auth", tags=["auth"])


async def _issue(session, response: Response, user: User) -> AuthOut:
    s = get_settings()
    access = create_access_token(user.id)
    raw, hashed = new_refresh_token()
    session.add(
        RefreshToken(
            user_id=user.id,
            token_hash=hashed,
            expires_at=datetime.now(UTC) + timedelta(days=s.refresh_token_days),
        )
    )
    await session.commit()
    common = {"httponly": True, "secure": s.cookie_secure, "samesite": "lax"}
    response.set_cookie(ACCESS_COOKIE, access, max_age=s.access_token_minutes * 60, path="/", **common)
    response.set_cookie(
        REFRESH_COOKIE, raw, max_age=s.refresh_token_days * 86400, path="/api/v1/auth", **common
    )
    return AuthOut(user=UserOut.model_validate(user), access_token=access)


@router.post("/register", response_model=AuthOut, status_code=201)
async def register(body: RegisterIn, response: Response, session: SessionDep):
    email = body.email.lower()
    if await session.scalar(select(User).where(func.lower(User.email) == email)):
        raise HTTPException(status.HTTP_409_CONFLICT, "An account with this email already exists")
    user = User(email=email, name=body.name.strip(), password_hash=hash_password(body.password))
    session.add(user)
    await session.flush()
    # Link to any member records created for this email before the person signed up.
    await session.execute(
        update(WorkspaceMember)
        .where(func.lower(WorkspaceMember.email) == email, WorkspaceMember.user_id.is_(None))
        .values(user_id=user.id)
    )
    return await _issue(session, response, user)


@router.post("/login", response_model=AuthOut)
async def login(body: LoginIn, response: Response, session: SessionDep):
    user = await session.scalar(select(User).where(func.lower(User.email) == body.email.lower()))
    if user is None or not verify_password(user.password_hash, body.password):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid email or password")
    return await _issue(session, response, user)


@router.post("/refresh", response_model=AuthOut)
async def refresh(request: Request, response: Response, session: SessionDep):
    raw = request.cookies.get(REFRESH_COOKIE)
    if not raw:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "No refresh token")
    token = await session.scalar(select(RefreshToken).where(RefreshToken.token_hash == hash_refresh_token(raw)))
    now = datetime.now(UTC)
    if token is None or token.revoked_at is not None or token.expires_at < now:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Refresh token invalid")
    token.revoked_at = now  # rotate: each refresh token is single-use
    user = await session.get(User, token.user_id)
    if user is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Refresh token invalid")
    return await _issue(session, response, user)


@router.post("/logout", status_code=204)
async def logout(request: Request, response: Response, session: SessionDep):
    raw = request.cookies.get(REFRESH_COOKIE)
    if raw:
        await session.execute(
            update(RefreshToken)
            .where(RefreshToken.token_hash == hash_refresh_token(raw))
            .values(revoked_at=datetime.now(UTC))
        )
        await session.commit()
    response.delete_cookie(ACCESS_COOKIE, path="/")
    response.delete_cookie(REFRESH_COOKIE, path="/api/v1/auth")


@router.get("/me", response_model=UserOut)
async def me(user: CurrentUser):
    return user
