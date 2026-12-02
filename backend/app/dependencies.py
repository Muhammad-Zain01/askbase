from fastapi import Request

from app.controllers.rag_controller import RagController
from app.controllers.session_controller import SessionController
from app.controllers.conversation_controller import ConversationController
from app.controllers.settings_controller import SettingsController


def get_rag_controller(request: Request) -> RagController:
    return request.app.state.rag_controller


def get_session_controller(request: Request) -> SessionController:
    return request.app.state.session_controller


def get_conversation_controller(request: Request) -> ConversationController:
    return request.app.state.conversation_controller


def get_settings_controller(request: Request) -> SettingsController:
    return request.app.state.settings_controller
