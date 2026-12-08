from datetime import date, datetime
from pathlib import Path
from hashlib import sha256
from typing import Literal
from uuid import uuid4

from fastapi import APIRouter, Depends, File, HTTPException, Query, Request, Response, UploadFile
from fastapi.responses import FileResponse
from starlette.concurrency import run_in_threadpool
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.app.core.response import build_success_response
from backend.app.core.config import settings
from backend.app.schemas.auth import AdminLoginRequest, AdminSessionResponse
from backend.app.schemas.about_profile import AboutProfileResponse, AboutProfileUpdate
from backend.app.schemas.common import ApiResponse
from backend.app.schemas.dashboard import (
    DashboardArticleListResponse,
    DashboardArticleScope,
    DashboardLengthBucket,
    DashboardOverviewResponse,
    DashboardViewsBucket,
)
from backend.app.schemas.site_settings import SiteSettings, SiteSettingsUpdate
from backend.app.services.dashboard import get_dashboard_articles, get_dashboard_overview
from backend.app.services.site_settings import get_site_settings, update_site_settings
from backend.app.schemas.visitor_location import VisitorLocation
from backend.app.schemas.visitor_record import (
    VisitorRecordCreate,
    VisitorDailyStatsResponse,
    VisitorRecordDeleteResponse,
    VisitorRecordListResponse,
    VisitorRecordResponse,
)
from backend.app.services.visitor_location import resolve_visitor_location
from backend.app.services.visitor_records import (
    create_visitor_record,
    delete_visitor_record,
    delete_visitor_records,
    get_visitor_daily_stats,
    list_visitor_records,
)
from backend.app.core.database import get_db_session
from backend.app.models.article import ArticleLikeRecord
from backend.app.models.visitor_record import VisitorRecord
from backend.app.schemas.article import (
    ArticleContextResponse,
    ArticleCreate,
    ArticleLikeResponse,
    ArticleListResponse,
    ArticleResponse,
    ArticleUpdate,
)
from backend.app.schemas.content import (
    DashboardStatsResponse,
    NoteListResponse,
    NotePayload,
    NoteResponse,
    SeriesDetailResponse,
    SeriesListResponse,
    SeriesPayload,
    SeriesResponse,
)
from backend.app.schemas.media import MediaCleanupResponse, MediaListResponse
from backend.app.schemas.gallery import (
    GalleryCharacterOrderPayload,
    GalleryCharacterPayload,
    GalleryCharacterResponse,
    GalleryChapterPayload,
    GalleryChapterOrderPayload,
    GalleryChapterResponse,
    GalleryImageUploadResult,
    GalleryResponse,
    GallerySettingsPayload,
    GallerySettingsResponse,
)
from backend.app.schemas.taxonomy import (
    ArticleTaxonomyResponse,
    TaxonomyItem,
    TaxonomyListResponse,
    TaxonomyPayload,
)
from backend.app.schemas.daily_learning import (
    DailyLearningRunListResponse,
    DailyLearningRunResponse,
    DailyLearningSettingsResponse,
    DailyLearningSettingsUpdate,
    DailyLearningTestResponse,
)
from backend.app.schemas.guestbook import (
    GuestbookCreate,
    GuestbookManageItem,
    GuestbookManageList,
    GuestbookPublicList,
    GuestbookReplyUpdate,
    GuestbookStatusUpdate,
)
from backend.app.services.articles import (
    create_article,
    delete_article,
    get_article,
    get_article_list_response,
    get_public_article,
    get_article_context,
    like_article,
    update_article,
)
from backend.app.services.content import (
    create_note,
    create_series,
    delete_note,
    delete_series,
    get_dashboard_stats,
    get_note,
    get_note_by_slug,
    get_series,
    get_series_by_slug,
    get_series_detail,
    list_notes,
    next_note_slug,
    list_series,
    update_note,
    update_series,
)
from backend.app.services.about_profile import (
    get_about_profile,
    serialize_about_profile,
    update_about_profile,
)
from backend.app.services.auth import (
    authenticate_admin,
    create_admin_session,
    delete_admin_session,
    require_admin_session,
)
from backend.app.services.media import cleanup_unreferenced_media_files, list_media_files, store_uploaded_image
from backend.app.services.object_storage import ObjectStorageError
from backend.app.services.gallery import (
    create_gallery_chapter,
    create_gallery_character,
    delete_gallery_chapter,
    delete_gallery_character,
    get_gallery,
    get_gallery_chapter,
    get_gallery_character,
    list_gallery_chapters,
    reorder_gallery_chapters,
    reorder_gallery_characters,
    update_gallery_chapter,
    update_gallery_character,
    update_gallery_settings,
)
from backend.app.services.gallery_media import (
    GalleryImageError,
    create_gallery_image_variants,
)
from backend.app.services.daily_learning import (
    DailyLearningAIError,
    DailyLearningConfigurationError,
    get_or_create_settings as get_daily_learning_settings,
    list_daily_learning_runs,
    queue_daily_learning_run,
    serialize_settings as serialize_daily_learning_settings,
    test_daily_learning_ai,
    update_daily_learning_settings,
)
from backend.app.models.article import ArticleCategory, ArticleTag
from backend.app.services.taxonomy import (
    create_category,
    create_tag,
    delete_category,
    delete_tag,
    get_article_taxonomy,
    list_categories,
    list_tags,
    update_category,
    update_tag,
)
from backend.app.models.guestbook import GuestbookMessage
from backend.app.services.guestbook import (
    create_message,
    list_manage_messages,
    list_public_messages,
    update_reply,
    update_status,
)

router = APIRouter()

MAX_IMAGE_SIZE = 10 * 1024 * 1024
MAX_RESUME_SIZE = 20 * 1024 * 1024
ALLOWED_IMAGE_TYPES = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
    "image/gif": ".gif",
}
ALLOWED_RESUME_TYPES = {
    "application/pdf": ".pdf",
}


@router.get("/guestbook", tags=["guestbook"], response_model=ApiResponse[GuestbookPublicList])
def read_guestbook(
    request: Request,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=50),
    session: Session = Depends(get_db_session),
) -> ApiResponse[GuestbookPublicList]:
    return build_success_response(request, list_public_messages(session, page, page_size))


@router.post("/guestbook", tags=["guestbook"], response_model=ApiResponse, status_code=202)
def write_guestbook(
    request: Request,
    payload: GuestbookCreate,
    response: Response,
    session: Session = Depends(get_db_session),
) -> ApiResponse:
    visitor_id = request.cookies.get("guestbook_visitor_id") or uuid4().hex
    if "guestbook_visitor_id" not in request.cookies:
        response.set_cookie("guestbook_visitor_id", visitor_id, max_age=60 * 60 * 24 * 365, httponly=True, samesite="lax")
    try:
        message = create_message(session, payload, visitor_id)
    except ValueError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error
    return build_success_response(request, {"id": message.id, "status": message.status}, message="留言已提交，审核通过后会公开显示")


@router.get("/guestbook/manage", tags=["guestbook"], response_model=ApiResponse[GuestbookManageList])
def read_manage_guestbook(
    request: Request,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    status: str | None = None,
    keyword: str | None = None,
    _admin_session: AdminSessionResponse = Depends(require_admin_session),
    session: Session = Depends(get_db_session),
) -> ApiResponse[GuestbookManageList]:
    return build_success_response(request, list_manage_messages(session, page, page_size, status, keyword))


@router.patch("/guestbook/{message_id}/status", tags=["guestbook"], response_model=ApiResponse)
def write_guestbook_status(
    request: Request,
    message_id: int,
    payload: GuestbookStatusUpdate,
    _admin_session: AdminSessionResponse = Depends(require_admin_session),
    session: Session = Depends(get_db_session),
) -> ApiResponse:
    message = session.get(GuestbookMessage, message_id)
    if message is None:
        raise HTTPException(status_code=404, detail="留言不存在")
    try:
        result = update_status(session, message, payload.status, payload.reason)
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error
    return build_success_response(request, GuestbookManageItem.model_validate(result), message="留言状态已更新")


@router.patch("/guestbook/{message_id}/reply", tags=["guestbook"], response_model=ApiResponse)
def write_guestbook_reply(
    request: Request,
    message_id: int,
    payload: GuestbookReplyUpdate,
    _admin_session: AdminSessionResponse = Depends(require_admin_session),
    session: Session = Depends(get_db_session),
) -> ApiResponse:
    message = session.get(GuestbookMessage, message_id)
    if message is None:
        raise HTTPException(status_code=404, detail="留言不存在")
    return build_success_response(request, GuestbookManageItem.model_validate(update_reply(session, message, payload.admin_reply)), message="回复已保存")


class ImageUploadResult(BaseModel):
    url: str
    filename: str
    content_type: str
    size: int


class FileUploadResult(ImageUploadResult):
    original_filename: str


@router.get("/health", tags=["system"], response_model=ApiResponse[dict[str, str]])
def health_check(request: Request) -> ApiResponse[dict[str, str]]:
    return build_success_response(
        request,
        {"status": "ok", "service": "personal-blog-api"},
    )


@router.get(
    "/daily-learning/settings",
    tags=["daily-learning"],
    response_model=ApiResponse[DailyLearningSettingsResponse],
)
def read_daily_learning_settings(
    request: Request,
    _admin_session: AdminSessionResponse = Depends(require_admin_session),
    session: Session = Depends(get_db_session),
) -> ApiResponse[DailyLearningSettingsResponse]:
    record = get_daily_learning_settings(session)
    return build_success_response(request, serialize_daily_learning_settings(session, record))


@router.put(
    "/daily-learning/settings",
    tags=["daily-learning"],
    response_model=ApiResponse[DailyLearningSettingsResponse],
)
def write_daily_learning_settings(
    request: Request,
    payload: DailyLearningSettingsUpdate,
    _admin_session: AdminSessionResponse = Depends(require_admin_session),
    session: Session = Depends(get_db_session),
) -> ApiResponse[DailyLearningSettingsResponse]:
    try:
        result = update_daily_learning_settings(session, payload)
    except DailyLearningConfigurationError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error
    return build_success_response(request, result, message="每日问答配置已保存")


@router.post(
    "/daily-learning/test",
    tags=["daily-learning"],
    response_model=ApiResponse[DailyLearningTestResponse],
)
def test_daily_learning_configuration(
    request: Request,
    _admin_session: AdminSessionResponse = Depends(require_admin_session),
    session: Session = Depends(get_db_session),
) -> ApiResponse[DailyLearningTestResponse]:
    try:
        result = test_daily_learning_ai(session)
    except DailyLearningConfigurationError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error
    except DailyLearningAIError as error:
        raise HTTPException(status_code=502, detail=str(error)) from error
    return build_success_response(request, result, message="AI 连接和内容格式验证通过")


@router.post(
    "/daily-learning/run-now",
    tags=["daily-learning"],
    response_model=ApiResponse[DailyLearningRunResponse],
)
def run_daily_learning_now(
    request: Request,
    _admin_session: AdminSessionResponse = Depends(require_admin_session),
    session: Session = Depends(get_db_session),
) -> ApiResponse[DailyLearningRunResponse]:
    try:
        result = queue_daily_learning_run(session)
    except DailyLearningConfigurationError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error
    message = "今天的文章已经发布" if result.status == "succeeded" else "生成任务已加入队列"
    return build_success_response(request, result, message=message)


@router.get(
    "/daily-learning/runs",
    tags=["daily-learning"],
    response_model=ApiResponse[DailyLearningRunListResponse],
)
def read_daily_learning_runs(
    request: Request,
    limit: int = Query(default=20, ge=1, le=100),
    _admin_session: AdminSessionResponse = Depends(require_admin_session),
    session: Session = Depends(get_db_session),
) -> ApiResponse[DailyLearningRunListResponse]:
    return build_success_response(request, list_daily_learning_runs(session, limit))


@router.post("/auth/login", tags=["auth"], response_model=ApiResponse[AdminSessionResponse])
def login_admin(
    request: Request,
    response: Response,
    payload: AdminLoginRequest,
) -> ApiResponse[AdminSessionResponse]:
    authenticate_admin(payload.username, payload.password)
    return build_success_response(
        request,
        create_admin_session(response, payload.username),
        message="登录成功",
    )


@router.get("/auth/me", tags=["auth"], response_model=ApiResponse[AdminSessionResponse])
def read_current_admin(
    request: Request,
    admin_session: AdminSessionResponse = Depends(require_admin_session),
) -> ApiResponse[AdminSessionResponse]:
    return build_success_response(request, admin_session)


@router.post("/auth/logout", tags=["auth"], response_model=ApiResponse[dict[str, bool]])
def logout_admin(
    request: Request,
    response: Response,
    _admin_session: AdminSessionResponse = Depends(require_admin_session),
) -> ApiResponse[dict[str, bool]]:
    delete_admin_session(request, response)
    return build_success_response(request, {"logged_out": True}, message="已退出登录")


def get_client_ip(request: Request) -> str:
    client_ip = request.client.host if request.client else "unknown"
    if client_ip not in settings.trusted_proxy_ip_list:
        return client_ip

    forwarded_for = request.headers.get("X-Forwarded-For")
    if not forwarded_for:
        return client_ip

    return forwarded_for.split(",", maxsplit=1)[0].strip()


def get_article_visitor_hash(request: Request, response: Response) -> str:
    visitor_id = request.cookies.get("article_visitor_id")
    if visitor_id is None or len(visitor_id) != 32:
        visitor_id = uuid4().hex
        response.set_cookie(
            key="article_visitor_id",
            value=visitor_id,
            max_age=60 * 60 * 24 * 365,
            httponly=True,
            samesite="lax",
        )
    identity = f"{settings.article_visitor_identity_secret}:{visitor_id}"
    return sha256(identity.encode("utf-8")).hexdigest()


@router.get("/visitor-location", tags=["site"], response_model=ApiResponse[VisitorLocation])
def read_visitor_location(request: Request) -> ApiResponse[VisitorLocation]:
    site_settings = get_site_settings()
    return build_success_response(
        request,
        resolve_visitor_location(
            get_client_ip(request),
            site_settings.owner_location_name,
            site_settings.owner_latitude,
            site_settings.owner_longitude,
        ),
    )


@router.post(
    "/visitor-records",
    tags=["visitor-records"],
    response_model=ApiResponse[VisitorRecordResponse],
)
def write_visitor_record(
    request: Request,
    payload: VisitorRecordCreate,
    session: Session = Depends(get_db_session),
) -> ApiResponse[VisitorRecordResponse]:
    ip = get_client_ip(request)
    try:
        location = resolve_visitor_location(ip, "", None, None)
    except Exception:
        location = VisitorLocation(ip=ip, location_available=False)
    record = create_visitor_record(
        session,
        payload,
        ip=ip,
        referer=request.headers.get("referer"),
        user_agent=request.headers.get("user-agent"),
        location=location,
    )
    return build_success_response(request, record, message="访客记录已保存")


@router.get(
    "/visitor-records",
    tags=["visitor-records"],
    response_model=ApiResponse[VisitorRecordListResponse],
)
def read_visitor_records(
    request: Request,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    ip: str | None = None,
    city: str | None = None,
    page_path: str | None = None,
    visited_from: date | None = None,
    visited_to: date | None = None,
    _admin_session: AdminSessionResponse = Depends(require_admin_session),
    session: Session = Depends(get_db_session),
) -> ApiResponse[VisitorRecordListResponse]:
    if visited_from and visited_to and visited_from > visited_to:
        raise HTTPException(status_code=422, detail="访问日期起始值不能晚于结束值")
    return build_success_response(
        request,
        list_visitor_records(
            session,
            page=page,
            page_size=page_size,
            ip=ip,
            city=city,
            page_path=page_path,
            visited_from=visited_from,
            visited_to=visited_to,
        ),
    )


@router.get(
    "/visitor-records/daily-stats",
    tags=["visitor-records"],
    response_model=ApiResponse[VisitorDailyStatsResponse],
)
def read_visitor_daily_stats(
    request: Request,
    session: Session = Depends(get_db_session),
) -> ApiResponse[VisitorDailyStatsResponse]:
    return build_success_response(request, get_visitor_daily_stats(session))


@router.delete(
    "/visitor-records/{record_id}",
    tags=["visitor-records"],
    response_model=ApiResponse[dict[str, int]],
)
def remove_visitor_record(
    request: Request,
    record_id: int,
    _admin_session: AdminSessionResponse = Depends(require_admin_session),
    session: Session = Depends(get_db_session),
) -> ApiResponse[dict[str, int]]:
    record = session.get(VisitorRecord, record_id)
    if record is None:
        raise HTTPException(status_code=404, detail="访客记录不存在")
    delete_visitor_record(session, record)
    return build_success_response(request, {"id": record_id}, message="访客记录已删除")


@router.delete(
    "/visitor-records",
    tags=["visitor-records"],
    response_model=ApiResponse[VisitorRecordDeleteResponse],
)
def remove_visitor_records(
    request: Request,
    visited_from: date | None = None,
    visited_to: date | None = None,
    _admin_session: AdminSessionResponse = Depends(require_admin_session),
    session: Session = Depends(get_db_session),
) -> ApiResponse[VisitorRecordDeleteResponse]:
    if visited_from is None and visited_to is None:
        raise HTTPException(status_code=422, detail="批量删除必须指定访问日期范围")
    if visited_from and visited_to and visited_from > visited_to:
        raise HTTPException(status_code=422, detail="访问日期起始值不能晚于结束值")
    deleted_count = delete_visitor_records(
        session,
        visited_from=visited_from,
        visited_to=visited_to,
    )
    return build_success_response(
        request,
        VisitorRecordDeleteResponse(
            deleted_count=deleted_count,
            visited_from=visited_from,
            visited_to=visited_to,
        ),
        message=f"已删除 {deleted_count} 条访客记录",
    )


@router.get("/site-settings", tags=["site"], response_model=ApiResponse[SiteSettings])
def read_site_settings(request: Request) -> ApiResponse[SiteSettings]:
    return build_success_response(request, get_site_settings())


@router.put("/site-settings", tags=["site"], response_model=ApiResponse[SiteSettings])
def write_site_settings(
    request: Request,
    payload: SiteSettingsUpdate,
    _admin_session: AdminSessionResponse = Depends(require_admin_session),
) -> ApiResponse[SiteSettings]:
    return build_success_response(request, update_site_settings(payload))


@router.get("/about-profile", tags=["about"], response_model=ApiResponse[AboutProfileResponse])
def read_about_profile(
    request: Request,
    session: Session = Depends(get_db_session),
) -> ApiResponse[AboutProfileResponse]:
    return build_success_response(request, serialize_about_profile(get_about_profile(session)))


@router.put("/about-profile", tags=["about"], response_model=ApiResponse[AboutProfileResponse])
def write_about_profile(
    request: Request,
    payload: AboutProfileUpdate,
    _admin_session: AdminSessionResponse = Depends(require_admin_session),
    session: Session = Depends(get_db_session),
) -> ApiResponse[AboutProfileResponse]:
    profile = update_about_profile(session, payload)
    return build_success_response(request, serialize_about_profile(profile), message="关于我资料已保存")


@router.get("/media/resumes/{filename}", tags=["media"])
def download_resume(
    filename: str,
    session: Session = Depends(get_db_session),
) -> FileResponse:
    if Path(filename).name != filename:
        raise HTTPException(status_code=404, detail="简历不存在")

    profile = get_about_profile(session)
    expected_suffix = f"/uploads/resumes/{filename}"
    if not profile.resume_url or not profile.resume_url.endswith(expected_suffix):
        raise HTTPException(status_code=404, detail="简历不存在")

    resume_path = settings.upload_path / "resumes" / filename
    if not resume_path.is_file():
        raise HTTPException(status_code=404, detail="简历不存在")

    return FileResponse(
        resume_path,
        media_type="application/pdf",
        filename=profile.resume_filename or "resume.pdf",
    )


@router.get("/media/files", tags=["media"], response_model=ApiResponse[MediaListResponse])
def read_media_files(
    request: Request,
    _admin_session: AdminSessionResponse = Depends(require_admin_session),
    session: Session = Depends(get_db_session),
) -> ApiResponse[MediaListResponse]:
    return build_success_response(request, list_media_files(session))


@router.delete(
    "/media/files/unreferenced",
    tags=["media"],
    response_model=ApiResponse[MediaCleanupResponse],
)
def delete_unreferenced_media_files(
    request: Request,
    storage: Literal["local", "oss"] = Query("local"),
    _admin_session: AdminSessionResponse = Depends(require_admin_session),
    session: Session = Depends(get_db_session),
) -> ApiResponse[MediaCleanupResponse]:
    try:
        cleanup_result = cleanup_unreferenced_media_files(session, storage)
    except ObjectStorageError as error:
        raise HTTPException(status_code=502, detail=str(error)) from error
    return build_success_response(request, cleanup_result, message="未引用文件已清理")


@router.get("/articles", tags=["articles"], response_model=ApiResponse[ArticleListResponse])
def read_public_articles(
    request: Request,
    response: Response,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=12, ge=1, le=50),
    category: str | None = None,
    tag: str | None = None,
    search: str | None = None,
    session: Session = Depends(get_db_session),
) -> ApiResponse[ArticleListResponse]:
    article_list, cache_status = get_article_list_response(
        session,
        public_only=True,
        page=page,
        page_size=page_size,
        category=category,
        tag=tag,
        search=search,
    )
    response.headers["X-Cache-Status"] = cache_status
    return build_success_response(
        request,
        article_list,
    )


@router.get("/article-taxonomy", tags=["article-taxonomy"], response_model=ApiResponse[ArticleTaxonomyResponse])
def read_article_taxonomy(
    request: Request,
    _admin_session: AdminSessionResponse = Depends(require_admin_session),
    session: Session = Depends(get_db_session),
) -> ApiResponse[ArticleTaxonomyResponse]:
    return build_success_response(request, get_article_taxonomy(session))


@router.get(
    "/article-taxonomy/categories",
    tags=["article-taxonomy"],
    response_model=ApiResponse[TaxonomyListResponse],
)
def read_article_categories(
    request: Request,
    _admin_session: AdminSessionResponse = Depends(require_admin_session),
    session: Session = Depends(get_db_session),
) -> ApiResponse[TaxonomyListResponse]:
    return build_success_response(request, list_categories(session))


@router.post(
    "/article-taxonomy/categories",
    tags=["article-taxonomy"],
    response_model=ApiResponse[TaxonomyItem],
)
def create_article_category(
    request: Request,
    payload: TaxonomyPayload,
    _admin_session: AdminSessionResponse = Depends(require_admin_session),
    session: Session = Depends(get_db_session),
) -> ApiResponse[TaxonomyItem]:
    try:
        item = create_category(session, payload)
    except ValueError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error
    return build_success_response(request, item, message="分类已创建")


@router.put(
    "/article-taxonomy/categories/{category_id}",
    tags=["article-taxonomy"],
    response_model=ApiResponse[TaxonomyItem],
)
def update_article_category(
    request: Request,
    category_id: int,
    payload: TaxonomyPayload,
    _admin_session: AdminSessionResponse = Depends(require_admin_session),
    session: Session = Depends(get_db_session),
) -> ApiResponse[TaxonomyItem]:
    category = session.get(ArticleCategory, category_id)
    if category is None:
        raise HTTPException(status_code=404, detail="分类不存在")
    try:
        item = update_category(session, category, payload)
    except ValueError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error
    return build_success_response(request, item, message="分类已更新")


@router.delete(
    "/article-taxonomy/categories/{category_id}",
    tags=["article-taxonomy"],
    response_model=ApiResponse[dict[str, int]],
)
def remove_article_category(
    request: Request,
    category_id: int,
    _admin_session: AdminSessionResponse = Depends(require_admin_session),
    session: Session = Depends(get_db_session),
) -> ApiResponse[dict[str, int]]:
    category = session.get(ArticleCategory, category_id)
    if category is None:
        raise HTTPException(status_code=404, detail="分类不存在")
    try:
        delete_category(session, category)
    except ValueError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error
    return build_success_response(request, {"id": category_id}, message="分类已删除")


@router.get(
    "/article-taxonomy/tags",
    tags=["article-taxonomy"],
    response_model=ApiResponse[TaxonomyListResponse],
)
def read_article_tags(
    request: Request,
    _admin_session: AdminSessionResponse = Depends(require_admin_session),
    session: Session = Depends(get_db_session),
) -> ApiResponse[TaxonomyListResponse]:
    return build_success_response(request, list_tags(session))


@router.post(
    "/article-taxonomy/tags",
    tags=["article-taxonomy"],
    response_model=ApiResponse[TaxonomyItem],
)
def create_article_tag(
    request: Request,
    payload: TaxonomyPayload,
    _admin_session: AdminSessionResponse = Depends(require_admin_session),
    session: Session = Depends(get_db_session),
) -> ApiResponse[TaxonomyItem]:
    try:
        item = create_tag(session, payload)
    except ValueError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error
    return build_success_response(request, item, message="标签已创建")


@router.put(
    "/article-taxonomy/tags/{tag_id}",
    tags=["article-taxonomy"],
    response_model=ApiResponse[TaxonomyItem],
)
def update_article_tag(
    request: Request,
    tag_id: int,
    payload: TaxonomyPayload,
    _admin_session: AdminSessionResponse = Depends(require_admin_session),
    session: Session = Depends(get_db_session),
) -> ApiResponse[TaxonomyItem]:
    tag = session.get(ArticleTag, tag_id)
    if tag is None:
        raise HTTPException(status_code=404, detail="标签不存在")
    try:
        item = update_tag(session, tag, payload)
    except ValueError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error
    return build_success_response(request, item, message="标签已更新")


@router.delete(
    "/article-taxonomy/tags/{tag_id}",
    tags=["article-taxonomy"],
    response_model=ApiResponse[dict[str, int]],
)
def remove_article_tag(
    request: Request,
    tag_id: int,
    _admin_session: AdminSessionResponse = Depends(require_admin_session),
    session: Session = Depends(get_db_session),
) -> ApiResponse[dict[str, int]]:
    tag = session.get(ArticleTag, tag_id)
    if tag is None:
        raise HTTPException(status_code=404, detail="标签不存在")
    try:
        delete_tag(session, tag)
    except ValueError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error
    return build_success_response(request, {"id": tag_id}, message="标签已删除")


@router.get("/articles/manage", tags=["articles"], response_model=ApiResponse[ArticleListResponse])
def read_manage_articles(
    request: Request,
    response: Response,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    category: str | None = None,
    tag: str | None = None,
    search: str | None = None,
    is_repost: bool | None = None,
    published_from: datetime | None = None,
    published_to: datetime | None = None,
    updated_from: datetime | None = None,
    updated_to: datetime | None = None,
    _admin_session: AdminSessionResponse = Depends(require_admin_session),
    session: Session = Depends(get_db_session),
) -> ApiResponse[ArticleListResponse]:
    if published_from and published_to and published_from > published_to:
        raise HTTPException(status_code=422, detail="发表时间起始值不能晚于结束值")
    if updated_from and updated_to and updated_from > updated_to:
        raise HTTPException(status_code=422, detail="最后更新时间起始值不能晚于结束值")

    article_list, cache_status = get_article_list_response(
        session,
        public_only=False,
        page=page,
        page_size=page_size,
        category=category,
        tag=tag,
        search=search,
        is_repost=is_repost,
        published_from=published_from,
        published_to=published_to,
        updated_from=updated_from,
        updated_to=updated_to,
    )
    response.headers["X-Cache-Status"] = cache_status
    return build_success_response(
        request,
        article_list,
    )


@router.get(
    "/articles/{slug}/context",
    tags=["articles"],
    response_model=ApiResponse[ArticleContextResponse],
)
def read_article_context(
    request: Request,
    slug: str,
    session: Session = Depends(get_db_session),
) -> ApiResponse[ArticleContextResponse]:
    context = get_article_context(session, slug)
    if context is None:
        raise HTTPException(status_code=404, detail="文章不存在")
    return build_success_response(request, context)


@router.get("/articles/{slug}", tags=["articles"], response_model=ApiResponse[ArticleResponse])
def read_public_article(
    request: Request,
    response: Response,
    slug: str,
    session: Session = Depends(get_db_session),
) -> ApiResponse[ArticleResponse]:
    visitor_hash = get_article_visitor_hash(request, response)
    article = get_public_article(session, slug)
    if article is None:
        raise HTTPException(status_code=404, detail="文章不存在")
    liked_by_current_visitor = session.scalar(
        select(ArticleLikeRecord.id).where(
            ArticleLikeRecord.article_id == article.id,
            ArticleLikeRecord.visitor_hash == visitor_hash,
        )
    ) is not None
    response_data = ArticleResponse.model_validate(article).model_copy(
        update={"liked_by_current_visitor": liked_by_current_visitor}
    )
    return build_success_response(request, response_data)


@router.post("/articles/{slug}/like", tags=["articles"], response_model=ApiResponse[ArticleLikeResponse])
def like_public_article(
    request: Request,
    response: Response,
    slug: str,
    session: Session = Depends(get_db_session),
) -> ApiResponse[ArticleLikeResponse]:
    visitor_hash = get_article_visitor_hash(request, response)
    article, liked_by_current_visitor = like_article(session, slug, visitor_hash)
    if article is None:
        raise HTTPException(status_code=404, detail="文章不存在")
    return build_success_response(
        request,
        ArticleLikeResponse(likes=article.likes, liked_by_current_visitor=liked_by_current_visitor),
        message="点赞成功" if liked_by_current_visitor else "点赞状态异常",
    )


@router.post("/articles", tags=["articles"], response_model=ApiResponse[ArticleResponse])
def create_manage_article(
    request: Request,
    payload: ArticleCreate,
    _admin_session: AdminSessionResponse = Depends(require_admin_session),
    session: Session = Depends(get_db_session),
) -> ApiResponse[ArticleResponse]:
    try:
        article = create_article(session, payload)
    except ValueError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error
    return build_success_response(request, ArticleResponse.model_validate(article), message="文章创建成功")


@router.put("/articles/{article_id}", tags=["articles"], response_model=ApiResponse[ArticleResponse])
def update_manage_article(
    request: Request,
    article_id: int,
    payload: ArticleUpdate,
    _admin_session: AdminSessionResponse = Depends(require_admin_session),
    session: Session = Depends(get_db_session),
) -> ApiResponse[ArticleResponse]:
    article = get_article(session, article_id)
    if article is None:
        raise HTTPException(status_code=404, detail="文章不存在")
    try:
        article = update_article(session, article, payload)
    except ValueError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error
    return build_success_response(request, ArticleResponse.model_validate(article), message="文章更新成功")


@router.delete("/articles/{article_id}", tags=["articles"], response_model=ApiResponse[dict[str, int]])
def delete_manage_article(
    request: Request,
    article_id: int,
    _admin_session: AdminSessionResponse = Depends(require_admin_session),
    session: Session = Depends(get_db_session),
) -> ApiResponse[dict[str, int]]:
    article = get_article(session, article_id)
    if article is None:
        raise HTTPException(status_code=404, detail="文章不存在")
    delete_article(session, article)
    return build_success_response(request, {"id": article_id}, message="文章已删除")


@router.get("/gallery", tags=["gallery"], response_model=ApiResponse[GalleryResponse])
def read_gallery(
    request: Request,
    session: Session = Depends(get_db_session),
) -> ApiResponse[GalleryResponse]:
    return build_success_response(request, get_gallery(session))


@router.get("/gallery/manage", tags=["gallery"], response_model=ApiResponse[GalleryResponse])
def read_manage_gallery(
    request: Request,
    _admin_session: AdminSessionResponse = Depends(require_admin_session),
    session: Session = Depends(get_db_session),
) -> ApiResponse[GalleryResponse]:
    return build_success_response(request, get_gallery(session, include_hidden=True))


@router.put(
    "/gallery/settings",
    tags=["gallery"],
    response_model=ApiResponse[GallerySettingsResponse],
)
def write_gallery_settings(
    request: Request,
    payload: GallerySettingsPayload,
    _admin_session: AdminSessionResponse = Depends(require_admin_session),
    session: Session = Depends(get_db_session),
) -> ApiResponse[GallerySettingsResponse]:
    result = update_gallery_settings(session, payload)
    return build_success_response(request, result, message="展厅设置已保存")


@router.get("/gallery/chapters", tags=["gallery"], response_model=ApiResponse[list[GalleryChapterResponse]])
def read_gallery_chapters(
    request: Request,
    _admin_session: AdminSessionResponse = Depends(require_admin_session),
    session: Session = Depends(get_db_session),
) -> ApiResponse[list[GalleryChapterResponse]]:
    return build_success_response(request, list_gallery_chapters(session, include_hidden=True))


@router.post("/gallery/chapters", tags=["gallery"], response_model=ApiResponse[GalleryChapterResponse])
def create_manage_gallery_chapter(
    request: Request,
    payload: GalleryChapterPayload,
    _admin_session: AdminSessionResponse = Depends(require_admin_session),
    session: Session = Depends(get_db_session),
) -> ApiResponse[GalleryChapterResponse]:
    try:
        result = create_gallery_chapter(session, payload)
    except ValueError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error
    return build_success_response(request, result, message="展厅分类已创建")


@router.put("/gallery/chapters/order", tags=["gallery"], response_model=ApiResponse[list[GalleryChapterResponse]])
def reorder_manage_gallery_chapters(
    request: Request,
    payload: GalleryChapterOrderPayload,
    _admin_session: AdminSessionResponse = Depends(require_admin_session),
    session: Session = Depends(get_db_session),
) -> ApiResponse[list[GalleryChapterResponse]]:
    try:
        result = reorder_gallery_chapters(session, payload.chapter_ids)
    except ValueError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error
    return build_success_response(request, result, message="展厅分类顺序已保存")


@router.put("/gallery/chapters/{chapter_id}", tags=["gallery"], response_model=ApiResponse[GalleryChapterResponse])
def update_manage_gallery_chapter(
    request: Request,
    chapter_id: int,
    payload: GalleryChapterPayload,
    _admin_session: AdminSessionResponse = Depends(require_admin_session),
    session: Session = Depends(get_db_session),
) -> ApiResponse[GalleryChapterResponse]:
    chapter = get_gallery_chapter(session, chapter_id)
    if chapter is None:
        raise HTTPException(status_code=404, detail="展厅分类不存在")
    try:
        result = update_gallery_chapter(session, chapter, payload)
    except ValueError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error
    return build_success_response(request, result, message="展厅分类已更新")


@router.delete("/gallery/chapters/{chapter_id}", tags=["gallery"], response_model=ApiResponse[dict[str, int]])
def delete_manage_gallery_chapter(
    request: Request,
    chapter_id: int,
    _admin_session: AdminSessionResponse = Depends(require_admin_session),
    session: Session = Depends(get_db_session),
) -> ApiResponse[dict[str, int]]:
    chapter = get_gallery_chapter(session, chapter_id)
    if chapter is None:
        raise HTTPException(status_code=404, detail="展厅分类不存在")
    try:
        delete_gallery_chapter(session, chapter)
    except ValueError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error
    return build_success_response(request, {"id": chapter_id}, message="展厅分类已删除")


@router.post(
    "/gallery/media/{kind}",
    tags=["gallery"],
    response_model=ApiResponse[GalleryImageUploadResult],
)
async def upload_gallery_image(
    kind: Literal["logo", "poster"],
    request: Request,
    _admin_session: AdminSessionResponse = Depends(require_admin_session),
    file: UploadFile = File(...),
) -> ApiResponse[GalleryImageUploadResult]:
    size = 0
    content = bytearray()
    try:
        while chunk := await file.read(1024 * 1024):
            size += len(chunk)
            if size > MAX_IMAGE_SIZE:
                raise HTTPException(status_code=413, detail="图片大小不能超过 10 MB")
            content.extend(chunk)
    finally:
        await file.close()

    try:
        variants = create_gallery_image_variants(bytes(content), kind)
    except GalleryImageError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error
    return build_success_response(
        request,
        GalleryImageUploadResult(url=variants.url),
        message="展厅图片已处理",
    )


@router.post(
    "/gallery/characters",
    tags=["gallery"],
    response_model=ApiResponse[GalleryCharacterResponse],
)
def create_manage_gallery_character(
    request: Request,
    payload: GalleryCharacterPayload,
    _admin_session: AdminSessionResponse = Depends(require_admin_session),
    session: Session = Depends(get_db_session),
) -> ApiResponse[GalleryCharacterResponse]:
    try:
        result = create_gallery_character(session, payload)
    except ValueError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error
    return build_success_response(request, result, message="展厅人物已创建")


@router.put(
    "/gallery/characters/order",
    tags=["gallery"],
    response_model=ApiResponse[list[GalleryCharacterResponse]],
)
def reorder_manage_gallery_characters(
    request: Request,
    payload: GalleryCharacterOrderPayload,
    _admin_session: AdminSessionResponse = Depends(require_admin_session),
    session: Session = Depends(get_db_session),
) -> ApiResponse[list[GalleryCharacterResponse]]:
    try:
        result = reorder_gallery_characters(session, payload.character_ids)
    except ValueError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error
    return build_success_response(request, result, message="人物展示顺序已保存")


@router.put(
    "/gallery/characters/{character_id}",
    tags=["gallery"],
    response_model=ApiResponse[GalleryCharacterResponse],
)
def update_manage_gallery_character(
    request: Request,
    character_id: int,
    payload: GalleryCharacterPayload,
    _admin_session: AdminSessionResponse = Depends(require_admin_session),
    session: Session = Depends(get_db_session),
) -> ApiResponse[GalleryCharacterResponse]:
    character = get_gallery_character(session, character_id)
    if character is None:
        raise HTTPException(status_code=404, detail="展厅人物不存在")
    try:
        result = update_gallery_character(session, character, payload)
    except ValueError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error
    return build_success_response(request, result, message="展厅人物已更新")


@router.delete(
    "/gallery/characters/{character_id}",
    tags=["gallery"],
    response_model=ApiResponse[dict[str, int]],
)
def delete_manage_gallery_character(
    request: Request,
    character_id: int,
    _admin_session: AdminSessionResponse = Depends(require_admin_session),
    session: Session = Depends(get_db_session),
) -> ApiResponse[dict[str, int]]:
    character = get_gallery_character(session, character_id)
    if character is None:
        raise HTTPException(status_code=404, detail="展厅人物不存在")
    delete_gallery_character(session, character)
    return build_success_response(request, {"id": character_id}, message="展厅人物已删除")


@router.get("/series", tags=["series"], response_model=ApiResponse[SeriesListResponse])
def read_series_list(
    request: Request,
    session: Session = Depends(get_db_session),
) -> ApiResponse[SeriesListResponse]:
    return build_success_response(request, list_series(session))


@router.get("/series/{slug}", tags=["series"], response_model=ApiResponse[SeriesDetailResponse])
def read_series_detail(
    request: Request,
    slug: str,
    session: Session = Depends(get_db_session),
) -> ApiResponse[SeriesDetailResponse]:
    series = get_series_by_slug(session, slug)
    if series is None:
        raise HTTPException(status_code=404, detail="专题不存在")
    return build_success_response(request, get_series_detail(session, series))


@router.post("/series", tags=["series"], response_model=ApiResponse[SeriesResponse])
def create_manage_series(
    request: Request,
    payload: SeriesPayload,
    _admin_session: AdminSessionResponse = Depends(require_admin_session),
    session: Session = Depends(get_db_session),
) -> ApiResponse[SeriesResponse]:
    try:
        result = create_series(session, payload)
    except ValueError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error
    return build_success_response(request, result, message="专题创建成功")


@router.put("/series/{series_id}", tags=["series"], response_model=ApiResponse[SeriesResponse])
def update_manage_series(
    request: Request,
    series_id: int,
    payload: SeriesPayload,
    _admin_session: AdminSessionResponse = Depends(require_admin_session),
    session: Session = Depends(get_db_session),
) -> ApiResponse[SeriesResponse]:
    series = get_series(session, series_id)
    if series is None:
        raise HTTPException(status_code=404, detail="专题不存在")
    try:
        result = update_series(session, series, payload)
    except ValueError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error
    return build_success_response(request, result, message="专题更新成功")


@router.delete("/series/{series_id}", tags=["series"], response_model=ApiResponse[dict[str, int]])
def delete_manage_series(
    request: Request,
    series_id: int,
    _admin_session: AdminSessionResponse = Depends(require_admin_session),
    session: Session = Depends(get_db_session),
) -> ApiResponse[dict[str, int]]:
    series = get_series(session, series_id)
    if series is None:
        raise HTTPException(status_code=404, detail="专题不存在")
    try:
        delete_series(session, series)
    except ValueError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error
    return build_success_response(request, {"id": series_id}, message="专题已删除，文章关联已解除")


@router.get("/notes", tags=["notes"], response_model=ApiResponse[NoteListResponse])
def read_notes(
    request: Request,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    tag: str | None = None,
    session: Session = Depends(get_db_session),
) -> ApiResponse[NoteListResponse]:
    return build_success_response(
        request, list_notes(session, page=page, page_size=page_size, tag=tag)
    )


@router.get("/notes/next-slug", tags=["notes"], response_model=ApiResponse[dict[str, str]])
def read_next_note_slug(
    request: Request,
    _admin_session: AdminSessionResponse = Depends(require_admin_session),
    session: Session = Depends(get_db_session),
) -> ApiResponse[dict[str, str]]:
    return build_success_response(request, {"slug": next_note_slug(session)})


@router.get("/notes/{slug}", tags=["notes"], response_model=ApiResponse[NoteResponse])
def read_note(
    request: Request,
    slug: str,
    session: Session = Depends(get_db_session),
) -> ApiResponse[NoteResponse]:
    note = get_note_by_slug(session, slug)
    if note is None:
        raise HTTPException(status_code=404, detail="动态不存在")
    return build_success_response(request, NoteResponse.model_validate(note))


@router.post("/notes", tags=["notes"], response_model=ApiResponse[NoteResponse])
def create_manage_note(
    request: Request,
    payload: NotePayload,
    _admin_session: AdminSessionResponse = Depends(require_admin_session),
    session: Session = Depends(get_db_session),
) -> ApiResponse[NoteResponse]:
    try:
        note = create_note(session, payload)
    except ValueError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error
    return build_success_response(request, NoteResponse.model_validate(note), message="动态创建成功")


@router.put("/notes/{note_id}", tags=["notes"], response_model=ApiResponse[NoteResponse])
def update_manage_note(
    request: Request,
    note_id: int,
    payload: NotePayload,
    _admin_session: AdminSessionResponse = Depends(require_admin_session),
    session: Session = Depends(get_db_session),
) -> ApiResponse[NoteResponse]:
    note = get_note(session, note_id)
    if note is None:
        raise HTTPException(status_code=404, detail="动态不存在")
    try:
        note = update_note(session, note, payload)
    except ValueError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error
    return build_success_response(request, NoteResponse.model_validate(note), message="动态更新成功")


@router.delete("/notes/{note_id}", tags=["notes"], response_model=ApiResponse[dict[str, int]])
def delete_manage_note(
    request: Request,
    note_id: int,
    _admin_session: AdminSessionResponse = Depends(require_admin_session),
    session: Session = Depends(get_db_session),
) -> ApiResponse[dict[str, int]]:
    note = get_note(session, note_id)
    if note is None:
        raise HTTPException(status_code=404, detail="动态不存在")
    delete_note(session, note)
    return build_success_response(request, {"id": note_id}, message="动态已删除")


@router.get(
    "/dashboard/overview",
    tags=["dashboard"],
    response_model=ApiResponse[DashboardOverviewResponse],
)
def read_dashboard_overview(
    request: Request,
    year: int | None = Query(default=None, ge=1970, le=2100),
    session: Session = Depends(get_db_session),
) -> ApiResponse[DashboardOverviewResponse]:
    return build_success_response(request, get_dashboard_overview(session, year=year))


@router.get(
    "/dashboard/articles",
    tags=["dashboard"],
    response_model=ApiResponse[DashboardArticleListResponse],
)
def read_dashboard_articles(
    request: Request,
    year: int | None = Query(default=None, ge=1970, le=2100),
    scope: DashboardArticleScope = Query(default="cumulative"),
    month: int | None = Query(default=None, ge=1, le=12),
    category: str | None = Query(default=None),
    tag: str | None = Query(default=None),
    series_id: int | None = Query(default=None, ge=1),
    series_only: bool = Query(default=False),
    length_bucket: DashboardLengthBucket | None = Query(default=None),
    views_bucket: DashboardViewsBucket | None = Query(default=None),
    date_value: str | None = Query(default=None, alias="date", pattern=r"^[0-9]{4}-[0-9]{2}-[0-9]{2}$"),
    q: str | None = Query(default=None, max_length=120),
    session: Session = Depends(get_db_session),
) -> ApiResponse[DashboardArticleListResponse]:
    try:
        published_date = date.fromisoformat(date_value) if date_value is not None else None
    except ValueError as error:
        raise HTTPException(status_code=422, detail="发布日期必须为有效的 YYYY-MM-DD 日期") from error
    result = get_dashboard_articles(
        session,
        year=year,
        scope=scope,
        month=month,
        category=category,
        tag=tag,
        series_id=series_id,
        series_only=series_only,
        length_bucket=length_bucket,
        views_bucket=views_bucket,
        published_date=published_date,
        q=q,
    )
    return build_success_response(request, result)


@router.get(
    "/dashboard/stats",
    tags=["dashboard"],
    response_model=ApiResponse[DashboardStatsResponse],
)
def read_dashboard_stats(
    request: Request,
    _admin_session: AdminSessionResponse = Depends(require_admin_session),
    session: Session = Depends(get_db_session),
) -> ApiResponse[DashboardStatsResponse]:
    return build_success_response(request, get_dashboard_stats(session))


@router.post(
    "/media/images",
    tags=["media"],
    response_model=ApiResponse[ImageUploadResult],
)
async def upload_image(
    request: Request,
    _admin_session: AdminSessionResponse = Depends(require_admin_session),
    file: UploadFile = File(...),
) -> ApiResponse[ImageUploadResult]:
    extension = ALLOWED_IMAGE_TYPES.get(file.content_type or "")
    if extension is None:
        raise HTTPException(status_code=415, detail="仅支持 JPG、PNG、WEBP 或 GIF 图片")

    filename = f"{uuid4().hex}{extension}"
    try:
        content = await file.read(MAX_IMAGE_SIZE + 1)
        if len(content) > MAX_IMAGE_SIZE:
            raise HTTPException(status_code=413, detail="图片大小不能超过 10 MB")
        if not content:
            raise HTTPException(status_code=422, detail="图片不能为空")
        url = await run_in_threadpool(
            store_uploaded_image, filename, content, file.content_type
        )
    except ObjectStorageError as error:
        raise HTTPException(status_code=502, detail="图片上传到对象存储失败，请稍后重试") from error
    finally:
        await file.close()

    result = ImageUploadResult(
        url=url,
        filename=filename,
        content_type=file.content_type or "application/octet-stream",
        size=len(content),
    )
    return build_success_response(request, result, message="图片上传成功")


@router.post(
    "/media/resumes",
    tags=["media"],
    response_model=ApiResponse[FileUploadResult],
)
async def upload_resume(
    request: Request,
    _admin_session: AdminSessionResponse = Depends(require_admin_session),
    file: UploadFile = File(...),
) -> ApiResponse[FileUploadResult]:
    filename_lower = (file.filename or "").lower()
    extension = ALLOWED_RESUME_TYPES.get(file.content_type or "")
    if extension is None and filename_lower.endswith(".pdf"):
        extension = ".pdf"
    if extension is None:
        raise HTTPException(status_code=415, detail="仅支持 PDF 简历")

    upload_dir = settings.upload_path / "resumes"
    upload_dir.mkdir(parents=True, exist_ok=True)
    filename = f"{uuid4().hex}{extension}"
    destination = upload_dir / filename
    size = 0

    try:
        with destination.open("wb") as target:
            while chunk := await file.read(1024 * 1024):
                size += len(chunk)
                if size > MAX_RESUME_SIZE:
                    destination.unlink(missing_ok=True)
                    raise HTTPException(status_code=413, detail="简历大小不能超过 20 MB")
                target.write(chunk)
    finally:
        await file.close()

    result = FileUploadResult(
        url=f"{settings.public_base_url.rstrip('/')}/uploads/resumes/{filename}",
        filename=filename,
        original_filename=file.filename or "resume.pdf",
        content_type="application/pdf",
        size=size,
    )
    return build_success_response(request, result, message="简历上传成功")
