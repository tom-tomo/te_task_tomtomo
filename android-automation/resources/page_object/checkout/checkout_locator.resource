*** Variables ***
# Step one: your information
${CHECKOUT_INFO_SCREEN}             accessibility_id=test-Checkout: Your Info
${CHECKOUT_FIRST_NAME_INPUT}        accessibility_id=test-First Name
${CHECKOUT_LAST_NAME_INPUT}         accessibility_id=test-Last Name
${CHECKOUT_POSTAL_CODE_INPUT}       accessibility_id=test-Zip/Postal Code
${CHECKOUT_CONTINUE_BUTTON_ID}      test-CONTINUE
${CHECKOUT_ERROR_MESSAGE}           xpath=//android.view.ViewGroup[@content-desc="test-Error message"]/android.widget.TextView
# Step two: overview
${CHECKOUT_OVERVIEW_SCREEN}         accessibility_id=test-CHECKOUT: OVERVIEW
${CHECKOUT_FINISH_BUTTON_ID}        test-FINISH
# Complete
${CHECKOUT_COMPLETE_SCREEN}         accessibility_id=test-CHECKOUT: COMPLETE!
${CHECKOUT_BACK_HOME_BUTTON_ID}     test-BACK HOME
