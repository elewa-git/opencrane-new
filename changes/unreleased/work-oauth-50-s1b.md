Members can connect a personal tool account through browser consent, see Connected
in My tools and use its tools in chat. My tools shows the required permissions
before sign-in and checks the original completion after a reload. Cancelled consent
connects nothing. Reload before provider sign-in keeps the reviewed consent link.
A refused start allows another attempt; an uncertain save keeps its original check. A local test provider supports this journey without a real account.
The local consent journey generates opaque test credentials and refuses fixture
credentials that would expose part of a key in the public account label. OAuth
failure logs identify the failing step without exposing callback values or tokens.
Refresh, reconnection and company OAuth remain separate work.
Signed-in non-members receive the usual access refusal even when OAuth is not configured.
