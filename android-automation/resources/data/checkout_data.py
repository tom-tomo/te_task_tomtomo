"""Customer data used on the checkout information step."""

CUSTOMERS = {
    "valid": {"first_name": "Pembeli", "last_name": "Bayaran", "postal_code": "12950"},
    "missing_first_name": {"first_name": "", "last_name": "Bayaran", "postal_code": "12950"},
    "missing_last_name": {"first_name": "Pembeli", "last_name": "", "postal_code": "12950"},
    "missing_postal_code": {"first_name": "Pembeli", "last_name": "Bayaran", "postal_code": ""},
}
