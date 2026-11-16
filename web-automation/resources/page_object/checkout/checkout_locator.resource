*** Variables ***
# Step one: your information
${CHECKOUT_FIRST_NAME_INPUT}    id=first-name
${CHECKOUT_LAST_NAME_INPUT}     id=last-name
${CHECKOUT_POSTAL_CODE_INPUT}   id=postal-code
${CHECKOUT_CONTINUE_BUTTON}     id=continue
${CHECKOUT_CANCEL_BUTTON}       id=cancel
${CHECKOUT_ERROR_MESSAGE}       css=[data-test="error"]
# Step two: overview
${CHECKOUT_ITEM_PRICE}          css=.cart_item .inventory_item_price
${CHECKOUT_ITEM_TOTAL_LABEL}    css=.summary_subtotal_label
${CHECKOUT_FINISH_BUTTON}       id=finish
# Complete
${CHECKOUT_COMPLETE_HEADER}     css=.complete-header
${CHECKOUT_BACK_HOME_BUTTON}    id=back-to-products
