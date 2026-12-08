"""CBOR is needed only for compressed tables from certain optional addons."""
try:
    import cbor2
except ImportError:
    cbor2 = None
