from backend.database import _candidate_urls


def _urls(configured):
    return [str(u) if isinstance(u, str) else u.render_as_string(hide_password=False) for _, u in _candidate_urls(configured)]


def test_supabase_direct_host_also_tries_ipv4_pooler(monkeypatch):
    monkeypatch.delenv("SUPABASE_POOLER_HOST", raising=False)
    urls = _urls("postgresql://postgres:s3cret@db.abcdefghij.supabase.co:5432/postgres")
    assert len(urls) == 2
    assert "db.abcdefghij.supabase.co" in urls[0]
    assert urls[1] == (
        "postgresql+psycopg2://postgres.abcdefghij:s3cret"
        "@aws-1-ap-south-1.pooler.supabase.com:5432/postgres"
    )


def test_pooler_host_can_be_overridden(monkeypatch):
    monkeypatch.setenv("SUPABASE_POOLER_HOST", "aws-0-eu-west-1.pooler.supabase.com")
    urls = _urls("postgres://postgres:pw@db.zzzz1234.supabase.co/postgres")
    assert "aws-0-eu-west-1.pooler.supabase.com:5432" in urls[1]


def test_other_hosts_get_no_extra_candidate():
    urls = _urls("postgresql://user:pw@ep-cool-name.neon.tech/db")
    assert len(urls) == 1


def test_address_is_pulled_out_of_surrounding_text(monkeypatch):
    monkeypatch.delenv("SUPABASE_POOLER_HOST", raising=False)
    urls = _urls("123456 , postgresql://postgres.abcd:pw@aws-1-ap-south-1.pooler.supabase.com:5432/postgres\n")
    assert urls == ["postgresql+psycopg2://postgres.abcd:pw@aws-1-ap-south-1.pooler.supabase.com:5432/postgres"]


def test_unencoded_symbols_in_password_still_parse():
    from backend.database import _normalize

    url = _normalize("postgresql://user:p@ss:w/rd@db.example.com:5432/app?sslmode=require")
    assert url.password == "p@ss:w/rd"
    assert url.host == "db.example.com" and url.port == 5432 and url.database == "app"
    assert url.query == {"sslmode": "require"}


def test_encoded_password_is_not_double_encoded():
    from backend.database import _normalize

    assert _normalize("postgres://user:p%40ss@h/db").password == "p@ss"
