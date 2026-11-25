"""
Ygnatiux Studio — Google Wallet Service & JWT Generator
======================================================
100% In-Memory Secret Manager Authentication (Cero archivos locales de credenciales)
"""

import json
import sys
import jwt
from google.cloud import secretmanager
from google.oauth2 import service_account
from googleapiclient.discovery import build
from googleapiclient.errors import HttpError

PROJECT_ID = "tgp-mind"
SECRET_NAME = "tgp-wallet-sa-key"
ISSUER_ID = "3388000000023251439"
MERCHANT_ID = "BCR2DN6DWK4ZHNIU"
CLASS_ID = f"{ISSUER_ID}.ygnatiux_studio_pass_v1"
OBJECT_ID = f"{ISSUER_ID}.ygnatiux_vip_member_001"

def get_service_account_info_from_secret_manager() -> dict:
    """Obtiene la credencial JSON privada directamente desde Secret Manager sin tocar el disco."""
    client = secretmanager.SecretManagerServiceClient()
    secret_path = f"projects/{PROJECT_ID}/secrets/{SECRET_NAME}/versions/latest"
    response = client.access_secret_version(request={"name": secret_path})
    payload = response.payload.data.decode("utf-8")
    return json.loads(payload)

def get_wallet_client(sa_info: dict):
    """Construye el cliente de API de Google Wallet usando credenciales en memoria."""
    scopes = ["https://www.googleapis.com/auth/wallet_object.issuer"]
    credentials = service_account.Credentials.from_service_account_info(sa_info, scopes=scopes)
    return build("walletobjects", "v1", credentials=credentials)

def ensure_generic_class(wallet_client) -> dict:
    """Verifica si la clase genérica existe; si no, la crea con estilo oscuro de lujo."""
    class_body = {
        "id": CLASS_ID,
        "issuerName": "Ygnatiux Studio",
        "reviewStatus": "UNDER_REVIEW",
        "hexBackgroundColor": "#0E1015",
        "multipleDevicesAndHoldersAllowedStatus": "ONE_USER_ALL_DEVICES"
    }

    try:
        existing = wallet_client.genericclass().get(resourceId=CLASS_ID).execute()
        print(f"[*] Clase encontrada: {CLASS_ID}")
        return existing
    except HttpError as err:
        if err.resp.status == 404:
            print(f"[+] Creando nueva clase genérica en Google Wallet: {CLASS_ID}...")
            created = wallet_client.genericclass().insert(body=class_body).execute()
            print(f"[✓] Clase creada exitosamente.")
            return created
        else:
            raise err

def create_save_jwt(sa_info: dict) -> str:
    """Genera un JWT firmado con la clave RSA de Secret Manager para guardar el pase."""
    generic_object = {
        "id": OBJECT_ID,
        "classId": CLASS_ID,
        "logo": {
            "sourceUri": {
                "uri": "https://ygnatiuxstudio.pages.dev/images/ygnatiux-studio-logo.png"
            },
            "contentDescription": {
                "defaultValue": {
                    "language": "es",
                    "value": "Ygnatiux Studio Logo"
                }
            }
        },
        "cardTitle": {
            "defaultValue": {
                "language": "es",
                "value": "YGNATIUX STUDIO"
            }
        },
        "subheader": {
            "defaultValue": {
                "language": "es",
                "value": "MEMBRESÍA VIP / EXPERIMENTAL"
            }
        },
        "header": {
            "defaultValue": {
                "language": "es",
                "value": "ACCESO EXCLUSIVO"
            }
        },
        "hexBackgroundColor": "#0E1015",
        "barcode": {
            "type": "QR_CODE",
            "value": "https://ygnatiuxstudio.pages.dev",
            "alternateText": "YGNATIUX-VIP-001"
        },
        "textModulesData": [
            {
                "id": "member_name",
                "header": "TITULAR",
                "body": "Fundador / Tester"
            },
            {
                "id": "status",
                "header": "ESTADO",
                "body": "Activo (Demo Mode)"
            }
        ]
    }

    claims = {
        "iss": sa_info["client_email"],
        "aud": "google",
        "origins": ["https://ygnatiuxstudio.pages.dev"],
        "typ": "savetowallet",
        "payload": {
            "genericObjects": [generic_object]
        }
    }

    token = jwt.encode(
        claims,
        sa_info["private_key"],
        algorithm="RS256",
        headers={"kid": sa_info.get("private_key_id", "")}
    )

    return f"https://pay.google.com/gp/v/save/{token}"

def main():
    print("=" * 65)
    print("  YGNATIUX STUDIO — GOOGLE WALLET BACKEND ENGINE")
    print("=" * 65)
    
    print("\n1. Conectando con Google Secret Manager en tgp-mind...")
    try:
        sa_info = get_service_account_info_from_secret_manager()
        print(f"[✓] Credencial privada cargada en memoria para: {sa_info.get('client_email')}")
    except Exception as e:
        print(f"[!] Error al acceder a Secret Manager: {e}")
        sys.exit(1)

    print("\n2. Verificando/Creando Clase de Pase en Google Wallet...")
    try:
        wallet_client = get_wallet_client(sa_info)
        ensure_generic_class(wallet_client)
    except HttpError as err:
        if err.resp.status in (401, 403):
            print(f"\n[AVISO DE AUTORIZACIÓN]")
            print(f"La Service Account todavía no tiene permisos sobre el Issuer ID {ISSUER_ID}.")
            print(f"Por favor entra a:")
            print(f"https://pay.google.com/business/console/users/{MERCHANT_ID}")
            print(f"y agrega a '{sa_info.get('client_email')}' como Desarrollador o Administrador.")
            print("\nAun así, generamos el enlace JWT para que puedas ver el token firmado:")
        else:
            print(f"[!] Error Http inesperado: {err}")
    except Exception as e:
        print(f"[!] Error al conectar con Wallet API: {e}")

    print("\n3. Generando enlace JWT directo 'Guardar en Google Wallet'...")
    try:
        save_url = create_save_jwt(sa_info)
        print("\n" + "=" * 65)
        print("URL DIRECTA PARA ABRIR EN TU GOOGLE PIXEL 7 PRO:")
        print("=" * 65)
        print(save_url)
        print("=" * 65)
    except Exception as e:
        print(f"[!] Error al firmar JWT: {e}")

if __name__ == "__main__":
    main()
