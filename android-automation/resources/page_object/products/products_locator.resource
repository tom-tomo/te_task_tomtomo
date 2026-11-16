*** Variables ***
${PRODUCTS_SCREEN}              accessibility_id=test-PRODUCTS
${PRODUCTS_ITEM_TITLE}          xpath=//android.widget.TextView[@content-desc="test-Item title"]
${PRODUCTS_FIRST_ITEM_PRICE}    xpath=(//android.widget.TextView[@content-desc="test-Price"])[1]
${PRODUCTS_FIRST_ITEM_TITLE}    xpath=(//android.widget.TextView[@content-desc="test-Item title"])[1]
${PRODUCTS_SORT_BUTTON}         accessibility_id=test-Modal Selector Button
# Dynamic locator templates - PRODUCT_NAME / OPTION_LABEL are substituted by the screen keywords.
${PRODUCTS_ADD_BUTTON_TPL}      xpath=//android.view.ViewGroup[@content-desc="test-Item"][.//android.widget.TextView[@text="PRODUCT_NAME"]]//android.view.ViewGroup[@content-desc="test-ADD TO CART"]
${PRODUCTS_REMOVE_BUTTON_TPL}   xpath=//android.view.ViewGroup[@content-desc="test-Item"][.//android.widget.TextView[@text="PRODUCT_NAME"]]//android.view.ViewGroup[@content-desc="test-REMOVE"]
${PRODUCTS_SORT_OPTION_TPL}     xpath=//android.widget.TextView[@text="OPTION_LABEL"]
