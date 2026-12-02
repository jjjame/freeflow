# Test examples: bad vs good

Pseudocode. Translate to the project's language and test framework; the
principles are the same in any stack.

## 1. Test behaviour, not implementation

```
# BAD: breaks when internals change, passes when behaviour is wrong
test "checkout calls the payment service":
    payments = mock(PaymentService)
    checkout(cart, payments)
    assert payments.charge was called with 15

# GOOD: asserts what a caller can observe
test "checkout of a valid cart confirms the order":
    order = checkout(cart_with_total(15), test_payment_method)
    assert order.status == "confirmed"
    assert order.charged == 15
```

## 2. Verify through the public interface

```
# BAD: reaches past the interface into storage
test "create user saves it":
    create_user(name="Alice")
    assert db.query("SELECT ... WHERE name='Alice'") is not empty

# GOOD: the interface that wrote it can read it back
test "a created user can be fetched by id":
    user = create_user(name="Alice")
    assert get_user(user.id).name == "Alice"
```

## 3. Expected values are independent literals

```
# BAD: recomputes the answer the way the code does; passes by construction
test "total sums line items":
    items = [10, 5]
    assert total(items) == sum(items)

# GOOD: a hand-derived literal from the spec
test "total sums line items":
    assert total([10, 5]) == 15
```

## 4. Assert the exact contract, not "something went wrong"

```
# BAD: any error, or the wrong error, passes
test "rejects a too-long name":
    result = validate_name("x" * 51)
    assert result is not ok

# GOOD: the specific outcome the spec defines, at the boundary
test "rejects a 51-character name with name_too_long":
    assert validate_name("x" * 51) == error("name_too_long")

test "accepts a 50-character name":
    assert validate_name("x" * 50) is ok
```

## 5. Fail for the right reason

```
# BAD red: fails because of a typo in the import, not missing behaviour
import { parseDuraton } from "durations"      # misspelt: test never runs

# GOOD red: the code runs and the assertion fails
#   expected 90, got error "not implemented"
```

## 6. Mock only at system boundaries

```
# BAD: mocks your own module, so the test checks the mock
test "report includes totals":
    stub(calculator.total, returns=42)
    assert build_report(data).total == 42

# GOOD: real collaborators; control only the clock, network or randomness
test "report is stamped with the current date":
    clock = fixed_clock("2030-01-02")
    assert build_report(data, clock).date == "2030-01-02"
```
