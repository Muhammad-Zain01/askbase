# What an organization member may do: members use the workspace, admins also publish, change settings and manage keys
# and people, owners also manage other owners and admins.
RANK = {"member": 0, "admin": 1, "owner": 2}


def at_least(role: str, minimum: str) -> bool:
    return RANK[role] >= RANK[minimum]
