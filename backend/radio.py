"""Radio propio (R1, opción C aprobada): «mantener para hablar» por invasión,
sobre WebSocket en este mismo backend (sin servicios ni dependencias nuevas).

- Canal = invasión. Entran sus participantes (con la invasión activa: desde
  el día anterior hasta el último día) y sus responsables (autoridad,
  coordinadores, organizador, encargado general) mientras no esté cerrada.
- Audio en vivo: PCM 16 kHz mono 16 bits en fragmentos binarios; solo puede
  hablar uno a la vez (turno del canal) y como máximo 60 s seguidos.
- NO se guarda el audio en vivo (privacidad); solo un registro de quién habló
  y cuándo (`radio_talk_log`).
- «Mensaje de voz» explícito: se guarda en GridFS (bucket `radio_messages`)
  y se borra solo a los 30 días.
- Conexión global: la app se conecta al entrar (en cualquier pantalla). Un
  oyente sin audio activo (bloqueado o silenciado) avisa `listen: false` y no
  recibe audio (ahorra datos); sí recibe quién habla.
- Con la app cerrada: aviso push «Fulano está hablando en el radio» a los
  participantes no conectados (solo si el dueño activa push; como máximo uno
  cada 5 minutos por canal).
- Limitación conocida (explicada en la pantalla): en iPhone, con la pantalla
  bloqueada o la app en segundo plano el navegador corta el audio; eso queda
  para R2 (app nativa).
- Turno: uno a la vez, máx. 60 s; si el que habla deja de mandar audio 6 s
  (se colgó, soltó tarde, perdió señal) o se desconecta, el turno se libera.
- Varias pestañas de la misma cuenta: cuentan como una persona y la propia
  voz nunca vuelve a las otras (sin eco).
- Las salas viven en memoria: Railway corre un solo proceso de uvicorn
  (Dockerfile.backend). Si se escala a varias instancias, hará falta un canal
  compartido (p. ej. Redis): hoy cada instancia tendría su propia sala."""
import asyncio
import json
import logging
import secrets
from datetime import date, datetime, timedelta, timezone
from typing import Optional
from uuid import uuid4

from bson import ObjectId
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from motor.motor_asyncio import AsyncIOMotorGridFSBucket

from invasion_alerts import is_participant
from invasion_participants import can_edit_participants
from server import db, get_current_user, session_payload, user_is_active, user_token_version

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/radio", tags=["radio"])

MAX_TALK_SECONDS = 60
TALK_IDLE_SECONDS = 6  # si el que tiene el turno no manda audio en 6 s (se colgó, soltó tarde, perdió señal), se libera
VOICE_RETENTION_DAYS = 30
MAX_VOICE_BYTES = 3 * 1024 * 1024
MAX_VOICE_SECONDS = 90
QUEUE_LIMIT = 64  # fragmentos pendientes por oyente antes de descartar (red lenta)


def now_utc() -> datetime:
    return datetime.now(timezone.utc)


def bucket() -> AsyncIOMotorGridFSBucket:
    return AsyncIOMotorGridFSBucket(db, bucket_name="radio_messages")


async def person_name(person_id: Optional[str], fallback: str = "Participante") -> str:
    from mentorship_outreach import person_display_name
    return (await person_display_name(person_id) if person_id else None) or fallback


CHURCH_CHANNEL = "ch-iglesia"
FREE_CHANNEL = "ch-libre"
DEFAULT_CHANNELS = {
    CHURCH_CHANNEL: {"name": "Toda la iglesia", "all_church": True, "everyone_talks": False},
    FREE_CHANNEL: {"name": "Canal libre", "all_church": True, "everyone_talks": True},  # aquí todo el mundo puede hablar
}


def is_radio_manager(user: dict) -> bool:
    from access_control import is_general_coordinator, is_global_pastoral_authority
    return is_global_pastoral_authority(user) or is_general_coordinator(user)


async def church_channel(channel_id: str) -> Optional[dict]:
    if channel_id.startswith(MINISTRY_PREFIX):
        return await ministry_channel(channel_id)
    doc = await db.radio_channels.find_one({"channel_id": channel_id, "active": {"$ne": False}}, {"_id": 0})
    if not doc and channel_id in DEFAULT_CHANNELS:  # «Toda la iglesia» y «Canal libre» existen siempre
        doc = {"channel_id": channel_id, **DEFAULT_CHANNELS[channel_id], "member_ids": [], "speaker_ids": [], "active": True}
        await db.radio_channels.update_one({"channel_id": channel_id}, {"$setOnInsert": {**doc, "created_at": now_utc()}}, upsert=True)
    return doc


MINISTRY_PREFIX = "ch-min-"


async def ministry_channel(channel_id: str) -> Optional[dict]:
    """Canal de un ministerio: lo escuchan solo sus integrantes; su líder lo administra."""
    ministry_id = channel_id[len(MINISTRY_PREFIX):]
    ministry = await db.ministry_catalog.find_one({"_id": ministry_id, "activo": True}, {"nombre": 1})
    if not ministry:
        return None
    settings = await db.radio_channels.find_one({"channel_id": channel_id}, {"_id": 0}) or {}
    from ministries import leadership_role_ids
    leaders = set(await leadership_role_ids())
    members, heads = set(), set()
    async for a in db.ministry_assignments.find({"ministry_id": ministry_id, "activo": True}, {"_id": 0, "person_id": 1, "role_id": 1}):
        members.add(a["person_id"])
        if a["role_id"] in leaders:
            heads.add(a["person_id"])
    return {"channel_id": channel_id, "name": f"Radio {ministry['nombre']}", "ministry_id": ministry_id, "all_church": False,
            "everyone_talks": settings.get("everyone_talks", True), "member_ids": sorted(members),
            "speaker_ids": sorted(heads | set(settings.get("speaker_ids") or [])), "leader_ids": sorted(heads), "active": True}


def can_manage_channel(channel: dict, user: dict) -> bool:
    return is_radio_manager(user) or (bool(channel.get("ministry_id")) and user.get("person_id") in (channel.get("leader_ids") or []))


def channel_can_talk(channel: dict, user: dict) -> bool:
    """Hablan la pastora y la coordinación, y las personas que ellas pongan como «puede hablar»."""
    return bool(channel.get("everyone_talks")) or is_radio_manager(user) or (user.get("person_id") in (channel.get("speaker_ids") or []))


async def radio_access(campaign_id: str, user: dict) -> dict:
    """Devuelve el canal (invasión o canal de la iglesia) si la persona puede usarlo; si no, 403/404/409."""
    if campaign_id.startswith("ch-"):
        channel = await church_channel(campaign_id)
        if not channel:
            raise HTTPException(status_code=404, detail="Canal no encontrado")
        if not (channel.get("all_church") or is_radio_manager(user) or user.get("person_id") in (channel.get("member_ids") or [])
                or user.get("person_id") in (channel.get("speaker_ids") or [])):
            raise HTTPException(status_code=403, detail="No estás en este canal de radio")
        return {"campaign_id": campaign_id, "name": channel["name"], "church_channel": channel, "can_talk": channel_can_talk(channel, user)}
    campaign = await db.outreach_campaigns.find_one({"campaign_id": campaign_id}, {"_id": 0})
    if not campaign:
        raise HTTPException(status_code=404, detail="Invasión no encontrada")
    if campaign.get("status") == "closed":
        raise HTTPException(status_code=409, detail="La invasión está cerrada")
    if can_edit_participants(user, campaign):
        return {**campaign, "can_talk": True}
    if not await is_participant(campaign, user.get("person_id")):
        raise HTTPException(status_code=403, detail="El canal de radio es solo para los participantes de esta invasión")
    today = date.today()
    start = date.fromisoformat(campaign["start_date"]) - timedelta(days=1)
    end = date.fromisoformat(campaign.get("end_date") or campaign["start_date"])
    if not (start <= today <= end):
        raise HTTPException(status_code=409, detail="El canal de radio se abre el día antes de la invasión y se cierra al terminar")
    return {**campaign, "can_talk": True}


# ------------------------------------------------------------------ salas en memoria
class Member:
    def __init__(self, websocket: WebSocket, user: dict, name: str):
        self.websocket = websocket
        self.user_id = user["user_id"]
        self.person_id = user.get("person_id")
        self.name = name
        self.queue: asyncio.Queue = asyncio.Queue(maxsize=QUEUE_LIMIT)
        self.sender: Optional[asyncio.Task] = None
        self.listen = True  # False = audio bloqueado o silenciado: no se le manda audio
        self.can_talk = True

    def offer(self, item) -> None:
        try:
            self.queue.put_nowait(item)
        except asyncio.QueueFull:  # oyente con red lenta: se descarta audio viejo, nunca se bloquea el canal
            try:
                self.queue.get_nowait()
                self.queue.put_nowait(item)
            except (asyncio.QueueEmpty, asyncio.QueueFull):
                pass

    async def pump(self) -> None:
        while True:
            item = await self.queue.get()
            if isinstance(item, (bytes, bytearray)):
                await self.websocket.send_bytes(item)
            else:
                await self.websocket.send_json(item)


class Room:
    def __init__(self, campaign_id: str):
        self.campaign_id = campaign_id
        self.members: dict[int, Member] = {}
        self.speaker: Optional[Member] = None
        self.speaker_since: Optional[datetime] = None
        self.last_audio: Optional[datetime] = None
        self.timer: Optional[asyncio.Task] = None

    def presence(self) -> dict:
        # Personas, no pestañas: la misma cuenta en dos pestañas cuenta una vez.
        people = {member.user_id: member.name for member in self.members.values()}
        names = sorted(set(people.values()))
        return {"type": "presence", "count": len(people), "names": names[:50],
                "speaker": self.speaker.name if self.speaker else None}

    def broadcast(self, message, exclude: Optional[Member] = None) -> None:
        audio = isinstance(message, (bytes, bytearray))
        for member in list(self.members.values()):
            if member is exclude:
                continue
            # Tu propia voz nunca vuelve a tus otras pestañas/dispositivos con la misma cuenta (eco).
            if audio and (not member.listen or (exclude is not None and member.user_id == exclude.user_id)):
                continue
            member.offer(message)

    async def start_talk(self, member: Member) -> bool:
        if not member.can_talk:
            member.offer({"type": "no_talk", "detail": "En este canal solo escuchas. Para hablar con todos, entra al «Canal libre»."})
            return False
        if self.speaker and self.speaker is not member:
            member.offer({"type": "busy", "speaker": self.speaker.name})
            return False
        self.speaker, self.speaker_since, self.last_audio = member, now_utc(), now_utc()
        self.timer = asyncio.create_task(self._limit(member))
        member.offer({"type": "talk_granted", "max_seconds": MAX_TALK_SECONDS})
        self.broadcast({"type": "speaking", "name": member.name, "person_id": member.person_id}, exclude=member)
        await push_speaking(self, member)
        return True

    async def _limit(self, member: Member) -> None:
        """Máximo 60 s seguidos y liberación si deja de llegar audio (turno colgado)."""
        while self.speaker is member:
            await asyncio.sleep(0.5)
            if self.speaker is not member:
                return
            now = now_utc()
            if (now - self.speaker_since).total_seconds() >= MAX_TALK_SECONDS:
                member.offer({"type": "talk_limit"})
                await self.end_talk(member)
                return
            if self.last_audio and (now - self.last_audio).total_seconds() >= TALK_IDLE_SECONDS:
                member.offer({"type": "talk_timeout"})
                await self.end_talk(member)
                return

    async def end_talk(self, member: Member) -> None:
        if self.speaker is not member:
            return
        started = self.speaker_since or now_utc()
        self.speaker, self.speaker_since, self.last_audio = None, None, None
        if self.timer and self.timer is not asyncio.current_task():
            self.timer.cancel()
        self.timer = None
        ended = now_utc()
        self.broadcast({"type": "stopped", "name": member.name})
        # Solo el registro (quién y cuándo); el audio en vivo no se guarda.
        await db.radio_talk_log.insert_one({"_id": str(uuid4()), "campaign_id": self.campaign_id, "person_id": member.person_id, "user_id": member.user_id,
                                            "name": member.name, "started_at": started, "ended_at": ended, "seconds": round((ended - started).total_seconds(), 1)})


ROOMS: dict[str, Room] = {}
PUSH_EVERY = timedelta(minutes=5)
_last_push: dict[str, datetime] = {}


async def push_speaking(room: Room, member: Member) -> None:
    """Push (sin aviso en la campana) a los del canal que no están conectados."""
    last = _last_push.get(room.campaign_id)
    if last and now_utc() - last < PUSH_EVERY:
        return
    _last_push[room.campaign_id] = now_utc()
    try:
        from push_notifications import send_push_background
        connected = {item.user_id for item in room.members.values()}
        if room.campaign_id.startswith("ch-"):
            channel = await church_channel(room.campaign_id) or {}
            query = {"is_active": {"$ne": False}} if channel.get("all_church") else {"is_active": {"$ne": False}, "person_id": {"$in": list(set(channel.get("member_ids") or []) | set(channel.get("speaker_ids") or []))}}
            title, link = f"Radio · {channel.get('name') or 'Iglesia'}", f"/radio/{room.campaign_id}"
        else:
            campaign = await db.outreach_campaigns.find_one({"campaign_id": room.campaign_id}, {"_id": 0, "assigned_mentor_ids": 1})
            person_ids = set(await db.invasion_participants.distinct("person_id", {"campaign_id": room.campaign_id, "status": {"$ne": "declined"}})) | set((campaign or {}).get("assigned_mentor_ids") or [])
            query = {"person_id": {"$in": list(person_ids)}, "is_active": {"$ne": False}}
            title, link = "Radio de la invasión", f"/invasiones/{room.campaign_id}/radio"
        users = [str(doc["_id"]) async for doc in db.users.find(query, {"_id": 1})]
        recipients = [user_id for user_id in users if user_id not in connected]
        if recipients:
            send_push_background(recipients, title, f"{member.name} está hablando en el radio", link)
    except Exception:  # noqa: BLE001 — el aviso nunca frena el turno
        logger.warning("radio: no se pudo enviar el aviso push", exc_info=True)


def room_for(campaign_id: str) -> Room:
    if campaign_id not in ROOMS:
        ROOMS[campaign_id] = Room(campaign_id)
    return ROOMS[campaign_id]


# ------------------------------------------------------------------ canales de la iglesia (fuera de invasiones)
class ChannelInput(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    all_church: bool = False
    everyone_talks: bool = False
    member_ids: list[str] = Field(default_factory=list, max_length=2000)
    speaker_ids: list[str] = Field(default_factory=list, max_length=200)


async def names_of(person_ids: list) -> list:
    oids = [ObjectId(pid) for pid in person_ids if ObjectId.is_valid(pid)]
    names = {str(d["_id"]): " ".join(filter(None, [d.get("nombre"), d.get("apellido")])) async for d in db.persons.find({"_id": {"$in": oids}}, {"nombre": 1, "apellido": 1})}
    return [{"person_id": pid, "name": names.get(pid) or "Persona"} for pid in person_ids if pid in names]


@router.get("/channels/mine", response_model=dict)
async def my_channels(current_user: dict = Depends(get_current_user)):
    """Canales de la iglesia donde está esta persona (el de toda la iglesia siempre)."""
    for default_id in DEFAULT_CHANNELS:
        await church_channel(default_id)
    manager = is_radio_manager(current_user)
    person_id = current_user.get("person_id")
    items = []
    async for ch in db.radio_channels.find({"active": {"$ne": False}, "ministry_id": {"$exists": False}}, {"_id": 0}).sort([("all_church", -1), ("name", 1)]):
        inside = ch.get("all_church") or person_id in (ch.get("member_ids") or []) or person_id in (ch.get("speaker_ids") or [])
        if not (inside or manager):
            continue
        room = ROOMS.get(ch["channel_id"])
        item = {"channel_id": ch["channel_id"], "name": ch["name"], "all_church": bool(ch.get("all_church")), "everyone_talks": bool(ch.get("everyone_talks")), "can_talk": channel_can_talk(ch, current_user),
                "online": room.presence()["count"] if room else 0, "members": len(ch.get("member_ids") or [])}
        if manager:
            item.update({"member_ids": await names_of(ch.get("member_ids") or []), "speaker_ids": await names_of(ch.get("speaker_ids") or [])})
        items.append(item)
    if person_id:  # canales de los ministerios donde sirve
        ministry_ids = await db.ministry_assignments.distinct("ministry_id", {"person_id": person_id, "activo": True})
        for ministry_id in ministry_ids:
            ch = await ministry_channel(f"{MINISTRY_PREFIX}{ministry_id}")
            if not ch:
                continue
            room = ROOMS.get(ch["channel_id"])
            items.append({"channel_id": ch["channel_id"], "name": ch["name"], "all_church": False, "everyone_talks": ch["everyone_talks"], "ministry_id": ministry_id,
                          "can_talk": channel_can_talk(ch, current_user), "online": room.presence()["count"] if room else 0, "members": len(ch["member_ids"]),
                          "can_manage": can_manage_channel(ch, current_user)})
    return {"items": items, "can_manage": manager}


@router.post("/channels", response_model=dict, status_code=201)
async def create_channel(payload: ChannelInput, current_user: dict = Depends(get_current_user)):
    if not is_radio_manager(current_user):
        raise HTTPException(status_code=403, detail="Solo la pastora o la coordinación crea canales")
    channel_id = f"ch-{uuid4().hex[:10]}"
    doc = {"channel_id": channel_id, "name": payload.name.strip(), "all_church": payload.all_church, "everyone_talks": payload.everyone_talks, "member_ids": sorted(set(payload.member_ids)),
           "speaker_ids": sorted(set(payload.speaker_ids)), "active": True, "created_by": current_user["user_id"], "created_at": now_utc()}
    await db.radio_channels.insert_one(doc)
    return {"channel_id": channel_id}


@router.put("/channels/{channel_id}", response_model=dict)
async def update_channel(channel_id: str, payload: ChannelInput, current_user: dict = Depends(get_current_user)):
    if not is_radio_manager(current_user):
        raise HTTPException(status_code=403, detail="Solo la pastora o la coordinación cambia los canales")
    if channel_id.startswith(MINISTRY_PREFIX):
        raise HTTPException(status_code=409, detail="El canal de un ministerio se administra dentro del ministerio")
    await church_channel(channel_id)
    update = {"name": payload.name.strip(), "everyone_talks": payload.everyone_talks, "member_ids": sorted(set(payload.member_ids)), "speaker_ids": sorted(set(payload.speaker_ids)), "updated_at": now_utc()}
    if channel_id != CHURCH_CHANNEL:
        update["all_church"] = payload.all_church
    result = await db.radio_channels.update_one({"channel_id": channel_id, "active": {"$ne": False}}, {"$set": update})
    if not result.matched_count:
        raise HTTPException(status_code=404, detail="Canal no encontrado")
    room = ROOMS.get(channel_id)  # quien ya está conectado recibe el permiso nuevo al momento
    if room:
        for m in room.members.values():
            m.can_talk = update["everyone_talks"] or is_radio_manager_cached(m) or m.person_id in update["speaker_ids"]
    return {"ok": True}


def is_radio_manager_cached(member) -> bool:
    return getattr(member, "manager", False)


class MinistryChannelInput(BaseModel):
    everyone_talks: bool = True
    speaker_ids: list[str] = Field(default_factory=list, max_length=200)


@router.get("/ministry/{ministry_id}", response_model=dict)
async def get_ministry_channel(ministry_id: str, current_user: dict = Depends(get_current_user)):
    ch = await ministry_channel(f"{MINISTRY_PREFIX}{ministry_id}")
    if not ch:
        raise HTTPException(status_code=404, detail="Ministerio no encontrado")
    if not (current_user.get("person_id") in ch["member_ids"] or is_radio_manager(current_user)):
        raise HTTPException(status_code=403, detail="Este canal es solo para los integrantes del ministerio")
    room = ROOMS.get(ch["channel_id"])
    extra = [pid for pid in ch["speaker_ids"] if pid not in ch["leader_ids"]]
    return {"channel_id": ch["channel_id"], "name": ch["name"], "everyone_talks": ch["everyone_talks"], "members": len(ch["member_ids"]),
            "online": room.presence()["count"] if room else 0, "can_manage": can_manage_channel(ch, current_user), "speaker_ids": await names_of(extra)}


@router.put("/ministry/{ministry_id}", response_model=dict)
async def set_ministry_channel(ministry_id: str, payload: MinistryChannelInput, current_user: dict = Depends(get_current_user)):
    channel_id = f"{MINISTRY_PREFIX}{ministry_id}"
    ch = await ministry_channel(channel_id)
    if not ch:
        raise HTTPException(status_code=404, detail="Ministerio no encontrado")
    if not can_manage_channel(ch, current_user):
        raise HTTPException(status_code=403, detail="Solo el líder del ministerio, la pastora o la coordinación administra este canal")
    await db.radio_channels.update_one({"channel_id": channel_id}, {"$set": {"channel_id": channel_id, "ministry_id": ministry_id, "everyone_talks": payload.everyone_talks,
                                                                            "speaker_ids": sorted(set(payload.speaker_ids)), "active": True, "updated_at": now_utc()}}, upsert=True)
    fresh = await ministry_channel(channel_id)
    room = ROOMS.get(channel_id)
    if room:
        for m in room.members.values():
            m.can_talk = fresh["everyone_talks"] or is_radio_manager_cached(m) or m.person_id in fresh["speaker_ids"]
    return {"ok": True}


@router.delete("/channels/{channel_id}", response_model=dict)
async def delete_channel(channel_id: str, current_user: dict = Depends(get_current_user)):
    if not is_radio_manager(current_user):
        raise HTTPException(status_code=403, detail="Solo la pastora o la coordinación borra canales")
    if channel_id in DEFAULT_CHANNELS or channel_id.startswith(MINISTRY_PREFIX):
        raise HTTPException(status_code=409, detail="Este canal no se borra (los de toda la iglesia y los de cada ministerio existen siempre)")
    await db.radio_channels.update_one({"channel_id": channel_id}, {"$set": {"active": False, "updated_at": now_utc()}})
    return {"ok": True}


TICKET_SECONDS = 60


@router.post("/ticket/{campaign_id}", response_model=dict)
async def radio_ticket(campaign_id: str, current_user: dict = Depends(get_current_user)):
    """Boleto de UN SOLO USO y 60 segundos para abrir el canal. El navegador no puede mandar cabeceras en un
    WebSocket; antes la sesión completa iba en la dirección (y quedaba en los registros). El boleto no sirve para nada más."""
    await radio_access(campaign_id, current_user)
    ticket = secrets.token_urlsafe(32)
    await db.radio_tickets.insert_one({"_id": ticket, "user_id": current_user["user_id"], "campaign_id": campaign_id,
                                       "token_version": current_user.get("token_version"), "expires_at": now_utc() + timedelta(seconds=TICKET_SECONDS)})
    return {"ticket": ticket, "expires_in": TICKET_SECONDS}


async def user_from_ticket(ticket: Optional[str], campaign_id: str) -> dict:
    doc = await db.radio_tickets.find_one_and_delete({"_id": ticket or "", "campaign_id": campaign_id}) if ticket else None
    expires = doc.get("expires_at") if doc else None
    if expires is not None and expires.tzinfo is None:
        expires = expires.replace(tzinfo=timezone.utc)
    if not doc or expires is None or expires < now_utc() or not ObjectId.is_valid(doc.get("user_id") or ""):
        raise HTTPException(status_code=401, detail="El acceso a la radio venció. Vuelva a abrir la radio.")
    db_user = await db.users.find_one({"_id": ObjectId(doc["user_id"])})
    if not db_user or not user_is_active(db_user) or doc.get("token_version") != user_token_version(db_user):
        raise HTTPException(status_code=401, detail="No autorizado")
    return session_payload(db_user, {"user_id": doc["user_id"], "email": db_user.get("email"), "rol": db_user.get("rol"), "token_version": user_token_version(db_user)})


@router.websocket("/ws/{campaign_id}")
async def radio_socket(websocket: WebSocket, campaign_id: str, ticket: Optional[str] = None):
    """Se entra con un boleto de un solo uso (POST /ticket), nunca con la sesión en la dirección."""
    try:
        user = await user_from_ticket(ticket, campaign_id)
        if user.get("must_change_password") or (user.get("onboarding_required") and not user.get("onboarding_completed_at")):
            raise HTTPException(status_code=403, detail="Complete el ingreso antes de usar la radio")
        access = await radio_access(campaign_id, user)
    except HTTPException as exc:
        await websocket.accept()
        await websocket.send_json({"type": "error", "status": exc.status_code, "detail": exc.detail})
        await websocket.close(code=4000 + exc.status_code if 400 <= exc.status_code < 1000 else 4400)
        return
    await websocket.accept()
    room = room_for(campaign_id)
    member = Member(websocket, user, await person_name(user.get("person_id"), user.get("nombre") or "Participante"))
    member.can_talk = bool(access.get("can_talk", True))
    member.manager = is_radio_manager(user)
    room.members[id(member)] = member
    member.sender = asyncio.create_task(member.pump())
    member.offer({"type": "welcome", "name": member.name, "sample_rate": 16000, "max_seconds": MAX_TALK_SECONDS, "can_talk": member.can_talk})
    room.broadcast(room.presence())
    try:
        while True:
            message = await websocket.receive()
            if message.get("type") == "websocket.disconnect":
                break
            if message.get("bytes") is not None:
                if room.speaker is member:  # solo el que tiene el turno transmite
                    room.last_audio = now_utc()
                    room.broadcast(message["bytes"], exclude=member)
                continue
            try:
                parsed = json.loads(message.get("text") or "{}")
                kind = parsed.get("type")
            except (ValueError, AttributeError):
                continue
            if kind == "ptt_start":
                await room.start_talk(member)
            elif kind == "ptt_end":
                await room.end_talk(member)
            elif kind == "ping":
                member.offer({"type": "pong"})
            elif kind == "listen":
                member.listen = bool(parsed.get("on", True))
    except WebSocketDisconnect:
        pass
    except Exception:  # noqa: BLE001 — una conexión rota nunca tumba el canal
        logger.warning("radio: conexión cerrada con error", exc_info=True)
    finally:
        await room.end_talk(member)
        room.members.pop(id(member), None)
        if member.sender:
            member.sender.cancel()
        if room.members:
            room.broadcast(room.presence())
        else:
            ROOMS.pop(campaign_id, None)


# ------------------------------------------------------------------ mensajes de voz y registro
def voice_view(doc: dict) -> dict:
    return {key: (value.isoformat() if isinstance(value, datetime) else value) for key, value in doc.items() if key not in {"_id", "gridfs_id"}}


@router.get("/{campaign_id}", response_model=dict)
async def radio_state(campaign_id: str, current_user: dict = Depends(get_current_user)):
    campaign = await radio_access(campaign_id, current_user)
    room = ROOMS.get(campaign_id)
    log = await db.radio_talk_log.find({"campaign_id": campaign_id}, {"_id": 0, "name": 1, "started_at": 1, "seconds": 1}).sort("started_at", -1).limit(30).to_list(30)
    messages = await db.radio_voice_messages.find({"campaign_id": campaign_id, "expires_at": {"$gt": now_utc()}}, {"_id": 0}).sort("created_at", -1).limit(50).to_list(50)
    return {"campaign_id": campaign_id, "name": campaign.get("name"), "online": room.presence() if room else {"count": 0, "names": [], "speaker": None},
            "talk_log": [voice_view(item) for item in log], "voice_messages": [voice_view(item) for item in messages],
            "retention_days": VOICE_RETENTION_DAYS, "max_talk_seconds": MAX_TALK_SECONDS, "max_voice_seconds": MAX_VOICE_SECONDS,
            "can_talk": bool(campaign.get("can_talk", True)), "church_channel": campaign_id.startswith("ch-"), "can_manage": is_radio_manager(current_user)}


@router.post("/{campaign_id}/messages", response_model=dict, status_code=201)
async def post_voice_message(campaign_id: str, audio: UploadFile = File(...), duration_seconds: float = Form(0), client_request_id: str = Form(...),
                             current_user: dict = Depends(get_current_user)):
    """Mensaje de voz explícito (queda en el canal 30 días). Idempotente por clave."""
    access = await radio_access(campaign_id, current_user)
    if not access.get("can_talk", True):
        raise HTTPException(status_code=403, detail="En este canal solo escuchas")
    existing = await db.radio_voice_messages.find_one({"client_request_id": client_request_id}, {"_id": 0})
    if existing:
        return {**voice_view(existing), "duplicate": True}
    content_type = (audio.content_type or "").split(";")[0].strip().lower()
    if not content_type.startswith("audio/"):
        raise HTTPException(status_code=415, detail="Solo se aceptan grabaciones de audio")
    data = await audio.read(MAX_VOICE_BYTES + 1)
    if len(data) > MAX_VOICE_BYTES:
        raise HTTPException(status_code=413, detail="El mensaje de voz es demasiado largo")
    if not data:
        raise HTTPException(status_code=422, detail="La grabación está vacía")
    name = await person_name(current_user.get("person_id"), current_user.get("nombre") or "Participante")
    created = now_utc()
    gridfs_id = await bucket().upload_from_stream(f"radio-{campaign_id}-{created.timestamp()}", data, metadata={"campaign_id": campaign_id, "content_type": content_type})
    message_id = str(uuid4())
    doc = {"_id": message_id, "message_id": message_id, "campaign_id": campaign_id, "client_request_id": client_request_id, "gridfs_id": gridfs_id,
           "person_id": current_user.get("person_id"), "name": name, "content_type": content_type, "bytes": len(data),
           "duration_seconds": round(min(max(duration_seconds, 0), MAX_VOICE_SECONDS), 1), "created_at": created, "expires_at": created + timedelta(days=VOICE_RETENTION_DAYS)}
    await db.radio_voice_messages.insert_one(doc)
    room = ROOMS.get(campaign_id)
    if room:
        room.broadcast({"type": "voice_message", **voice_view(doc)})
    return {**voice_view(doc), "duplicate": False}


@router.get("/{campaign_id}/messages/{message_id}/audio")
async def get_voice_audio(campaign_id: str, message_id: str, current_user: dict = Depends(get_current_user)):
    await radio_access(campaign_id, current_user)
    doc = await db.radio_voice_messages.find_one({"campaign_id": campaign_id, "message_id": message_id, "expires_at": {"$gt": now_utc()}}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Mensaje no encontrado o vencido")
    stream = await bucket().open_download_stream(ObjectId(doc["gridfs_id"]) if not isinstance(doc["gridfs_id"], ObjectId) else doc["gridfs_id"])
    data = await stream.read()
    return StreamingResponse(iter([data]), media_type=doc["content_type"], headers={"Cache-Control": "private, max-age=3600"})


async def purge_expired_voice_messages() -> int:
    """Borra los mensajes de voz con más de 30 días (documento y archivo)."""
    removed = 0
    async for doc in db.radio_voice_messages.find({"expires_at": {"$lte": now_utc()}}, {"_id": 1, "gridfs_id": 1}):
        try:
            await bucket().delete(doc["gridfs_id"])
        except Exception:  # noqa: BLE001 — el archivo ya no estaba
            pass
        await db.radio_voice_messages.delete_one({"_id": doc["_id"]})
        removed += 1
    return removed


async def _purge_loop() -> None:
    while True:
        try:
            await purge_expired_voice_messages()
        except Exception:  # noqa: BLE001
            logger.warning("radio: limpieza de mensajes vencidos falló", exc_info=True)
        await asyncio.sleep(6 * 3600)


_purge_task: Optional[asyncio.Task] = None


async def ensure_indexes() -> None:
    global _purge_task
    await db.radio_voice_messages.create_index("client_request_id", unique=True)
    await db.radio_voice_messages.create_index([("campaign_id", 1), ("created_at", -1)])
    await db.radio_voice_messages.create_index("expires_at")
    await db.radio_talk_log.create_index([("campaign_id", 1), ("started_at", -1)])
    await db.radio_tickets.create_index("expires_at", expireAfterSeconds=0)  # los boletos sin usar se borran solos
    if _purge_task is None:
        _purge_task = asyncio.create_task(_purge_loop())
