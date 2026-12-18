from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: str = "postgresql+psycopg://tab:tab@localhost:5432/tab"
    # Leave empty to use the in-process event bus (fine for one server).
    redis_url: str = ""


@lru_cache
def get_settings() -> Settings:
    return Settings()
